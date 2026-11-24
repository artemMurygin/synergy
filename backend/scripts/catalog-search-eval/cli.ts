/**
 * CLI замера качества и задержки поиска по каталогу (D13).
 *
 *   npm run catalog:search-eval -- [--rerank-model <id>] [--no-rerank] [--only <n>] [--help]
 *
 * Вызывает платные модели OpenRouter (эмбеддинг запроса и реранкинг): запускается только явно.
 * Коды выхода: 0 успех; 1 ошибка аргументов, набора вопросов, env или БД.
 * Отчёт — в консоль и в JSON `src/modules/price-policy-rag/data/search-eval/<ISO>.json`.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { createPool } from 'slonik';
import { PRICE_POLICY_RAG_CONFIG } from '../../src/modules/price-policy-rag/price-policy-rag.config';
import { SearchCatalogUseCase } from '../../src/modules/price-policy-rag/application/use-cases/search-catalog.use-case';
import { EmbeddingClient } from '../../src/modules/price-policy-rag/infrastructure/openrouter/embedding-client';
import { Reranker } from '../../src/modules/price-policy-rag/infrastructure/openrouter/reranker';
import { CatalogSearchQuery } from '../../src/modules/price-policy-rag/infrastructure/persistence/catalog-search-query';
import { validateEnv } from '../../src/shared/config/env.schema';
import {
    EVAL_FLAGS,
    hitAt,
    meanReciprocalRank,
    parseEvalArgs,
    questionsSchema,
    summarizeSteps,
    QUESTION_CATEGORIES,
    type EvalQuestion,
    type StepTimings,
} from './eval-metrics';

const BACKEND_DIR = resolve(__dirname, '../..');
export const REPORTS_DIR = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/data/search-eval');
export const QUESTIONS_PATH = resolve(__dirname, 'questions.json');
const HIT_K = 8;

/** Логгер-заглушка: сбои шагов видны в поле degraded отчёта. */
const silentLogger = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    info: () => undefined,
    debug: () => undefined,
} as unknown as PinoLogger;

interface QuestionResult {
    readonly id: string;
    readonly category: EvalQuestion['category'];
    readonly question: string;
    readonly expected: readonly string[];
    readonly ranked: readonly string[];
    readonly hit: boolean;
    readonly rank: number | null;
    readonly degraded: readonly string[];
    readonly timings: StepTimings;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

const fmt = (n: number): string => n.toFixed(3);
const ms = (n: number): string => `${n.toFixed(0)} мс`;

async function loadQuestions(only: number | undefined): Promise<EvalQuestion[]> {
    const parsed = questionsSchema.safeParse(JSON.parse(await readFile(QUESTIONS_PATH, 'utf8')));
    if (!parsed.success) {
        throw new Error(`questions.json не прошёл проверку: ${parsed.error.message}`);
    }
    return only === undefined ? parsed.data : parsed.data.slice(0, only);
}

function printHelp(): void {
    console.log(`Замер поиска по каталогу. Платные вызовы OpenRouter.\nФлаги: ${EVAL_FLAGS.join(', ')}`);
    console.log('  --rerank-model <id>  модель реранкинга (по умолчанию из price-policy-rag.config.ts)');
    console.log('  --no-rerank          без реранкинга: качество и задержка только по RRF');
    console.log('  --only <n>           первые n вопросов набора');
}

/** Точка входа: возвращает код выхода, ничего не бросает. */
export async function runSearchEval(argv: readonly string[]): Promise<number> {
    try {
        const args = parseEvalArgs(argv);
        if (args.help) {
            printHelp();
            return 0;
        }
        const questions = await loadQuestions(args.only);
        const env = validateEnv(process.env);
        const apiKey = env.OPENROUTER_API_KEY;
        if (!apiKey) throw new Error('OPENROUTER_API_KEY не задан: замер без ключа бессмысленен');
        const rerankModel = args.rerank ? (args.rerankModel ?? PRICE_POLICY_RAG_CONFIG.base.rerankModel) : null;

        const pool = await createPool(env.POSTGRES_URL);
        try {
            const useCase = new SearchCatalogUseCase(
                new CatalogSearchQuery(pool),
                new EmbeddingClient({
                    baseUrl: env.OPENROUTER_BASE_URL,
                    apiKey,
                    model: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                    fetchImpl: fetch,
                    sleep: (delay) => new Promise((done) => setTimeout(done, delay)),
                    random: Math.random,
                }),
                rerankModel === null
                    ? null
                    : new Reranker({
                          baseUrl: env.OPENROUTER_BASE_URL,
                          apiKey,
                          model: rerankModel,
                          documentChars: PRICE_POLICY_RAG_CONFIG.base.rerankDocumentChars,
                          fetchImpl: fetch,
                      }),
                silentLogger,
                { embeddingModel: PRICE_POLICY_RAG_CONFIG.base.embeddingModel },
            );

            const startedAt = new Date();
            const results: QuestionResult[] = [];
            for (const q of questions) {
                const outcome = await useCase.execute({
                    ...(q.query === undefined ? {} : { query: q.query }),
                    kind: q.kind,
                    filters: q.filters,
                    sort: 'relevance',
                    limit: HIT_K,
                });
                const ranked = outcome.results.map((card) => card.sourceId);
                const index = ranked.findIndex((id) => q.expected.includes(id));
                results.push({
                    id: q.id,
                    category: q.category,
                    question: q.question,
                    expected: q.expected,
                    ranked,
                    hit: index !== -1,
                    rank: index === -1 ? null : index + 1,
                    degraded: outcome.degraded,
                    timings: outcome.timings,
                });
                console.log(
                    `${q.id.padEnd(6)} ${index === -1 ? 'MISS' : `#${String(index + 1)}  `} ${ms(outcome.timings.totalMs)}  ${q.question}`,
                );
            }

            const cases = results.map((r) => ({ ranked: r.ranked, expected: r.expected }));
            const summary = {
                questions: results.length,
                [`hit@${String(HIT_K)}`]: hitAt(cases, HIT_K),
                mrr: meanReciprocalRank(cases),
                latency: summarizeSteps(results.map((r) => r.timings)),
                byCategory: Object.fromEntries(
                    QUESTION_CATEGORIES.map((category) => {
                        const own = results.filter((r) => r.category === category);
                        const ownCases = own.map((r) => ({ ranked: r.ranked, expected: r.expected }));
                        return [category, { questions: own.length, hit: hitAt(ownCases, HIT_K), mrr: meanReciprocalRank(ownCases) }];
                    }),
                ),
            };
            console.log(
                `\nРеранкинг: ${rerankModel ?? 'выключен (только RRF)'}\nВопросов: ${String(summary.questions)}`,
            );
            console.log(`hit@${String(HIT_K)}: ${fmt(hitAt(cases, HIT_K))}  MRR: ${fmt(summary.mrr)}`);
            for (const [step, { p50, p95 }] of Object.entries(summary.latency)) {
                console.log(`  ${step.padEnd(10)} p50 ${ms(p50)}  p95 ${ms(p95)}`);
            }
            const degradedCount = results.filter((r) => r.degraded.length > 0).length;
            if (degradedCount > 0) console.log(`Вопросов с деградацией шагов: ${String(degradedCount)}`);

            const path = resolve(REPORTS_DIR, `${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
            await mkdir(REPORTS_DIR, { recursive: true });
            await writeFile(
                path,
                `${JSON.stringify(
                    {
                        startedAt: startedAt.toISOString(),
                        rerankModel,
                        embeddingModel: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
                        summary,
                        results,
                    },
                    null,
                    2,
                )}\n`,
                'utf8',
            );
            console.log(`Отчёт: ${path}`);
            return 0;
        } finally {
            await pool.end();
        }
    } catch (error) {
        console.error(messageOf(error));
        return 1;
    }
}

async function main(): Promise<void> {
    const envFile = resolve(BACKEND_DIR, '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    process.exitCode = await runSearchEval(process.argv.slice(2));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === __filename) {
    main().catch((error: unknown) => {
        console.error(messageOf(error));
        process.exitCode = 1;
    });
}
