import { z } from 'zod';

/** Ранжированная выдача поиска и ожидаемые source_id одного вопроса. */
export interface RankedCase {
    readonly ranked: readonly string[];
    readonly expected: readonly string[];
}

/** Лучший (наименьший) ранг ожидаемой записи, с 1; null - в выдаче нет. */
function bestRank({ ranked, expected }: RankedCase): number | null {
    const index = ranked.findIndex((id) => expected.includes(id));
    return index === -1 ? null : index + 1;
}

/** Доля вопросов, где ожидаемая запись есть в первых k (hit@k). */
export function hitAt(cases: readonly RankedCase[], k: number): number {
    if (cases.length === 0) return 0;
    const hits = cases.filter((c) => {
        const rank = bestRank(c);
        return rank !== null && rank <= k;
    }).length;
    return hits / cases.length;
}

/** Средний обратный ранг (MRR); вопрос без ожидаемой записи в выдаче даёт 0. */
export function meanReciprocalRank(cases: readonly RankedCase[]): number {
    if (cases.length === 0) return 0;
    const sum = cases.reduce((acc, c) => {
        const rank = bestRank(c);
        return acc + (rank === null ? 0 : 1 / rank);
    }, 0);
    return sum / cases.length;
}

/** Перцентиль методом ближайшего ранга; пустой массив - 0. */
export function percentile(values: readonly number[], p: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
    return sorted[Math.min(rank, sorted.length) - 1];
}

export interface StepTimings {
    readonly embeddingMs: number;
    readonly facetsMs: number;
    readonly sqlMs: number;
    readonly rerankMs: number;
    readonly totalMs: number;
}

export interface LatencySummary {
    readonly p50: number;
    readonly p95: number;
}

export type StepsSummary = Record<'embedding' | 'facets' | 'sql' | 'rerank' | 'total', LatencySummary>;

/** p50 и p95 по шагам конвейера поиска. */
export function summarizeSteps(timings: readonly StepTimings[]): StepsSummary {
    const of = (pick: (t: StepTimings) => number): LatencySummary => {
        const values = timings.map(pick);
        return { p50: percentile(values, 50), p95: percentile(values, 95) };
    };
    return {
        embedding: of((t) => t.embeddingMs),
        facets: of((t) => t.facetsMs),
        sql: of((t) => t.sqlMs),
        rerank: of((t) => t.rerankMs),
        total: of((t) => t.totalMs),
    };
}

export interface EvalArgs {
    /** false - без реранкинга (только RRF). */
    readonly rerank: boolean;
    readonly rerankModel: string | undefined;
    readonly only: number | undefined;
    /** true - режим замера подходящих курсов (12 вопросов, оценки реранкера). */
    readonly related: boolean;
    readonly help: boolean;
}

export const EVAL_FLAGS = ['--rerank-model <id>', '--no-rerank', '--only <n>', '--related', '--help'] as const;

export class EvalArgsError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'EvalArgsError';
    }
}

/** Разбор флагов CLI замера; неизвестный флаг и неверные значения - EvalArgsError. */
export function parseEvalArgs(argv: readonly string[]): EvalArgs {
    let rerank = true;
    let rerankModel: string | undefined;
    let only: number | undefined;
    let related = false;
    let help = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--no-rerank') rerank = false;
        else if (arg === '--related') related = true;
        else if (arg === '--help' || arg === '-h') help = true;
        else if (arg === '--rerank-model') {
            const value = argv[++i];
            if (value === undefined || value.startsWith('--')) {
                throw new EvalArgsError('--rerank-model требует идентификатор модели');
            }
            rerankModel = value;
        } else if (arg === '--only') {
            const value = argv[++i];
            const n = value === undefined ? NaN : Number(value);
            if (!Number.isInteger(n) || n < 1) {
                throw new EvalArgsError('--only требует целое число >= 1');
            }
            only = n;
        } else {
            throw new EvalArgsError(`Неизвестный флаг ${arg}. Допустимые: ${EVAL_FLAGS.join(', ')}`);
        }
    }
    if (!rerank && rerankModel !== undefined) {
        throw new EvalArgsError('--no-rerank несовместим с --rerank-model');
    }
    if (related && !rerank) {
        throw new EvalArgsError('--related требует реранкинг: несовместим с --no-rerank');
    }
    return { rerank, rerankModel, only, related, help };
}

export const QUESTION_CATEGORIES = ['criteria', 'broad', 'name', 'course', 'price', 'exam'] as const;

/** Вход инструмента search_catalog в вопросе набора (camelCase, как CatalogFilterInput). */
const filtersSchema = z
    .object({
        formatGroup: z.array(z.enum(['distance', 'offline', 'part_time', 'evening_weekend'])),
        organisation: z.array(z.string()),
        priceMax: z.number().positive(),
        level: z.array(z.string()),
        admissionBase: z.array(z.enum(['grade9', 'grade11', 'spo', 'vo'])),
        governmentSupport: z.boolean(),
        courseKind: z.array(z.string()),
    })
    .partial()
    .strict();

export const questionSchema = z
    .object({
        id: z.string().min(1),
        question: z.string().min(1),
        kind: z.enum(['program', 'course', 'any']),
        query: z.string().optional(),
        filters: filtersSchema,
        expected: z.array(z.string().regex(/^(ПРГ|КРС)-\d+$/)).min(1),
        category: z.enum(QUESTION_CATEGORIES),
    })
    .strict();

export const questionsSchema = z
    .array(questionSchema)
    .min(30)
    .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, 'id вопросов должны быть уникальны');

export type EvalQuestion = z.infer<typeof questionSchema>;

/** Вопрос режима замера подходящих курсов: запрос о высшем образовании по теме. */
export const relatedQuestionSchema = z
    .object({
        id: z.string().min(1),
        question: z.string().min(1),
        query: z.string().min(1),
        level: z.array(z.string()).min(1),
        /** true - по теме в каталоге есть близкие курсы; false - блок быть не должен. */
        expectRelated: z.boolean(),
    })
    .strict();

export const RELATED_QUESTIONS_COUNT = 12;

export const relatedQuestionsSchema = z
    .array(relatedQuestionSchema)
    .length(RELATED_QUESTIONS_COUNT)
    .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, 'id вопросов должны быть уникальны');

export type RelatedQuestion = z.infer<typeof relatedQuestionSchema>;

/** Оценки реранкера по кандидатам-курсам одного вопроса. */
export interface RelatedScores {
    readonly id: string;
    readonly expectRelated: boolean;
    readonly scores: readonly number[];
}

export interface ThresholdSummary {
    readonly threshold: number;
    /** Среднее число курсов в блоке на вопрос. */
    readonly avgCourses: number;
    /** Вопросов, где блок непустой. */
    readonly withBlock: number;
    /** Вопросов с expectRelated, где блок есть. */
    readonly expectedCovered: number;
    /** Вопросов без expectRelated, где блок всё же есть. */
    readonly falseBlocks: number;
}

export const DEFAULT_THRESHOLDS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] as const;

/** Что дал бы каждый порог relatedCoursesMinScore (включительный, как в RelatedCoursesFinder). */
export function summarizeRelated(
    rows: readonly RelatedScores[],
    thresholds: readonly number[] = DEFAULT_THRESHOLDS,
): ThresholdSummary[] {
    return thresholds.map((threshold) => {
        const counts = rows.map((row) => row.scores.filter((score) => score >= threshold).length);
        const total = counts.reduce((acc, n) => acc + n, 0);
        return {
            threshold,
            avgCourses: rows.length === 0 ? 0 : total / rows.length,
            withBlock: counts.filter((n) => n > 0).length,
            expectedCovered: rows.filter((row, i) => row.expectRelated && counts[i] > 0).length,
            falseBlocks: rows.filter((row, i) => !row.expectRelated && counts[i] > 0).length,
        };
    });
}
