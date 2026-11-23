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
    readonly help: boolean;
}

export const EVAL_FLAGS = ['--rerank-model <id>', '--no-rerank', '--only <n>', '--help'] as const;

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
    let help = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--no-rerank') rerank = false;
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
    return { rerank, rerankModel, only, help };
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
