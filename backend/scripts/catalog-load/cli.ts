/**
 * CLI загрузчика каталога (D12).
 *
 *   npm run catalog:load -- [--dry-run] [--replace] [--skip-embeddings] [--embeddings-only] [--overwrite-edits]
 *
 * Коды выхода: 0 успех; 1 валидация, источник, БД, эмбеддинги, нет OPENROUTER_API_KEY; 2 таблицы каталога не пусты или --replace стёр бы ручные правки редактора (нужен --overwrite-edits).
 * Отчёт — в консоль и в JSON `src/modules/price-policy-rag/data/catalog-load/<ISO>-<режим>.json`.
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPool } from 'slonik';
import {
    EMBEDDINGS_ONLY_HINT,
    formatEmbeddingsSummary,
    formatReportSummary,
} from '../../src/modules/price-policy-rag/application/build-load-report';
import { ComputeEmbeddingsUseCase } from '../../src/modules/price-policy-rag/application/use-cases/compute-embeddings.use-case';
import { LoadCatalogUseCase } from '../../src/modules/price-policy-rag/application/use-cases/load-catalog.use-case';
import {
    CatalogHasManualEditsError,
    CatalogNotEmptyError,
    CatalogValidationFailedError,
} from '../../src/modules/price-policy-rag/domain/errors';
import type {
    EmbeddingsSummary,
    LoadReport,
} from '../../src/modules/price-policy-rag/domain/load-report';
import {
    catalogDictionariesFromSeed,
    type CatalogDictionaries,
} from '../../src/modules/price-policy-rag/domain/catalog-dictionaries';
import type { CatalogSourcePort } from '../../src/modules/price-policy-rag/domain/ports/catalog-source.port';
import { CatalogStorePort } from '../../src/modules/price-policy-rag/domain/ports/catalog-store.port';
import type { EmbeddingClientPort } from '../../src/modules/price-policy-rag/domain/ports/embedding-client.port';
import { EmbeddingClient } from '../../src/modules/price-policy-rag/infrastructure/openrouter/embedding-client';
import { CatalogDictionaryReader } from '../../src/modules/price-policy-rag/infrastructure/persistence/catalog-dictionary-reader';
import { CatalogStore } from '../../src/modules/price-policy-rag/infrastructure/persistence/catalog-store';
import { validateEnv } from '../../src/shared/config/env.schema';
import { serviceAccountTokenProvider } from '../programs-unified/google-auth';
import { GoogleSheetsGateway } from '../programs-unified/google-sheets-gateway';
import { parseCatalogLoadArgs, type CatalogLoadArgs } from './args';
import {
    QUALIFICATION_BOOK_ID,
    SUMMARY_BOOK_ID,
} from '../../src/modules/price-policy-rag/application/sheet-specs';
import { PRICE_POLICY_RAG_CONFIG } from '../../src/modules/price-policy-rag/price-policy-rag.config';
import { SheetCatalogSource } from './sheet-catalog-source';

const BACKEND_DIR = resolve(__dirname, '../..');
export const REPORTS_DIR = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/data/catalog-load');
export const DEFAULT_EMBEDDING_MODEL = PRICE_POLICY_RAG_CONFIG.base.embeddingModel;

export interface CliConfig {
    readonly postgresUrl: string;
    readonly openrouterApiKey?: string;
    readonly openrouterBaseUrl: string;
    readonly embeddingModel: string;
}

export interface OpenedStore {
    readonly store: CatalogStorePort;
    /** Справочники каталога из БД без кеша: читаются до разбора источника. */
    readDictionaries(): Promise<CatalogDictionaries>;
    close(): Promise<void>;
}

export interface CliDeps {
    /** Читает и проверяет env; вызывается только когда нужна БД (не в --dry-run). */
    loadConfig(): CliConfig;
    createSource(): CatalogSourcePort;
    openStore(config: CliConfig): Promise<OpenedStore>;
    createEmbeddingClient(config: CliConfig, apiKey: string): EmbeddingClientPort;
    reportsDir: string;
    now(): Date;
    writeReport(path: string, content: string): Promise<void>;
    log(line: string): void;
    error(line: string): void;
    /** LOG_LEVEL=debug: печатать стек ошибок. */
    debug?: boolean;
}

const NO_API_KEY_MESSAGE = `OPENROUTER_API_KEY не задан, ${EMBEDDINGS_ONLY_HINT}`;

type RunStatus = 'ok' | 'failed';

function modeOf(args: CatalogLoadArgs): string {
    if (args.embeddingsOnly) return 'embeddings-only';
    if (args.dryRun) return 'dry-run';
    return args.replace ? 'replace' : 'load';
}

/** Хранилище-заглушка для --dry-run: пул не создаётся, любое обращение — ошибка. */
class NoDatabaseStore extends CatalogStorePort {
    private fail(): never {
        throw new Error('--dry-run не обращается к БД');
    }
    writePlan(): never {
        return this.fail();
    }
    countCatalogRows(): never {
        return this.fail();
    }
    findDocumentsWithoutEmbedding(): never {
        return this.fail();
    }
    saveEmbeddings(): never {
        return this.fail();
    }
}

async function saveReport(deps: CliDeps, mode: string, report: unknown): Promise<string> {
    const stamp = deps.now().toISOString().replace(/[:.]/g, '-');
    const path = resolve(deps.reportsDir, `${stamp}-${mode}.json`);
    await deps.writeReport(path, `${JSON.stringify(report, null, 2)}\n`);
    return path;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Отчёт с признаком status: по нему отбирают неудачные прогоны. Сбой записи — сообщение и код 1. */
async function saveRunReport(
    deps: CliDeps,
    mode: string,
    report: object,
    status: RunStatus,
): Promise<boolean> {
    try {
        deps.log(`Отчёт: ${await saveReport(deps, mode, { ...report, status })}`);
        return true;
    } catch (saveError) {
        deps.error(`Не удалось сохранить отчёт: ${messageOf(saveError)}`);
        return false;
    }
}

/** Число документов без эмбеддинга после сбоя расчёта; null, если посчитать не удалось. */
async function countPendingDocuments(
    store: CatalogStorePort,
    model: string,
): Promise<number | null> {
    try {
        return (await store.findDocumentsWithoutEmbedding(model)).length;
    } catch {
        return null;
    }
}

function reportError(deps: CliDeps, error: unknown): void {
    deps.error(error instanceof Error ? error.message : String(error));
    if (deps.debug === true && error instanceof Error && error.stack) deps.error(error.stack);
}

/**
 * Отчёт прогона, упавшего до сводки: спека требует JSON после каждого прогона.
 * Сообщение об ошибке уже выведено reportError; сбой записи отчёта код выхода не меняет.
 */
async function reportFailure(deps: CliDeps, mode: string, error: unknown): Promise<void> {
    await saveRunReport(
        deps,
        mode,
        {
            mode,
            startedAt: deps.now().toISOString(),
            error: {
                name: error instanceof Error ? error.name : 'Error',
                message: messageOf(error),
            },
        },
        'failed',
    );
}

async function runEmbeddingsOnly(deps: CliDeps): Promise<number> {
    const config = deps.loadConfig();
    if (!config.openrouterApiKey) {
        deps.error(NO_API_KEY_MESSAGE);
        await reportFailure(deps, 'embeddings-only', new Error(NO_API_KEY_MESSAGE));
        return 1;
    }
    const opened = await deps.openStore(config);
    try {
        const result = await new ComputeEmbeddingsUseCase(
            opened.store,
            deps.createEmbeddingClient(config, config.openrouterApiKey),
        ).execute({ model: config.embeddingModel });
        const failed = result.error !== undefined;
        for (const line of formatEmbeddingsSummary(result)) deps.log(line);
        const saved = await saveRunReport(
            deps,
            'embeddings-only',
            { mode: 'embeddings-only', startedAt: deps.now().toISOString(), embeddings: result },
            failed ? 'failed' : 'ok',
        );
        if (result.error !== undefined) deps.error(result.error);
        return failed || !saved ? 1 : 0;
    } finally {
        await opened.close();
    }
}

async function runLoad(args: CatalogLoadArgs, deps: CliDeps): Promise<number> {
    const mode = modeOf(args);
    const config = args.dryRun ? null : deps.loadConfig();
    const embeddingModel = config?.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
    const opened = config === null ? null : await deps.openStore(config);
    try {
        const useCase = new LoadCatalogUseCase(
            deps.createSource(),
            opened?.store ?? new NoDatabaseStore(),
            {
                embeddingModel,
            },
        );
        let report: LoadReport;
        try {
            // dry-run не обращается к БД: справочники из seed-констант
            const dictionaries =
                opened === null ? catalogDictionariesFromSeed() : await opened.readDictionaries();
            report = await useCase.execute({
                dictionaries,
                mode: args.dryRun ? 'dry-run' : args.replace ? 'replace' : 'load',
                skipEmbeddings: args.skipEmbeddings,
                overwriteEdits: args.overwriteEdits,
            });
        } catch (error) {
            if (error instanceof CatalogValidationFailedError) {
                const failed = error.report as LoadReport;
                deps.log(formatReportSummary(failed));
                await saveRunReport(deps, mode, failed, 'failed');
                deps.error(error.message);
                return 1;
            }
            throw error;
        }

        let exitCode = 0;
        let finalReport = report;
        let pendingError: string | undefined;
        if (!args.dryRun && !args.skipEmbeddings && opened !== null && config !== null) {
            if (!config.openrouterApiKey) {
                pendingError = NO_API_KEY_MESSAGE;
                exitCode = 1;
            } else {
                let result: EmbeddingsSummary;
                try {
                    result = await new ComputeEmbeddingsUseCase(
                        opened.store,
                        deps.createEmbeddingClient(config, config.openrouterApiKey),
                    ).execute({ model: embeddingModel });
                } catch (error) {
                    // Каталог уже записан и закоммичен: отчёт с числом записанных строк не теряем,
                    // «не посчитано» — реальное число из БД или null, если его не узнать.
                    if (deps.debug === true && error instanceof Error && error.stack) {
                        deps.error(error.stack);
                    }
                    result = {
                        reused: 0,
                        computed: 0,
                        remaining: await countPendingDocuments(opened.store, embeddingModel),
                        totalTokens: 0,
                        error: messageOf(error),
                    };
                }
                finalReport = {
                    ...report,
                    embeddings: {
                        reused: report.embeddings?.reused ?? 0,
                        computed: result.computed,
                        remaining: result.remaining,
                        totalTokens: result.totalTokens,
                        ...(result.error === undefined ? {} : { error: result.error }),
                    },
                };
                if (result.error !== undefined) {
                    pendingError = result.error;
                    exitCode = 1;
                }
            }
        }
        deps.log(formatReportSummary(finalReport));
        const saved = await saveRunReport(
            deps,
            mode,
            finalReport,
            exitCode === 0 ? 'ok' : 'failed',
        );
        if (pendingError !== undefined) deps.error(pendingError);
        return saved ? exitCode : 1;
    } finally {
        await opened?.close();
    }
}

/** Точка входа: возвращает код выхода, ничего не бросает. */
export async function runCatalogLoad(argv: readonly string[], deps: CliDeps): Promise<number> {
    let args: CatalogLoadArgs;
    try {
        args = parseCatalogLoadArgs(argv);
    } catch (error) {
        reportError(deps, error);
        return 1;
    }
    try {
        return args.embeddingsOnly ? await runEmbeddingsOnly(deps) : await runLoad(args, deps);
    } catch (error) {
        reportError(deps, error);
        await reportFailure(deps, modeOf(args), error);
        return error instanceof CatalogNotEmptyError || error instanceof CatalogHasManualEditsError
            ? 2
            : 1;
    }
}

function productionDeps(): CliDeps {
    return {
        loadConfig: () => {
            const env = validateEnv(process.env);
            return {
                postgresUrl: env.POSTGRES_URL,
                openrouterApiKey: env.OPENROUTER_API_KEY,
                openrouterBaseUrl: env.OPENROUTER_BASE_URL,
                embeddingModel: DEFAULT_EMBEDDING_MODEL,
            };
        },
        createSource: () => {
            const tokens = serviceAccountTokenProvider();
            return new SheetCatalogSource({
                summary: new GoogleSheetsGateway(SUMMARY_BOOK_ID, tokens),
                qualification: new GoogleSheetsGateway(QUALIFICATION_BOOK_ID, tokens),
            });
        },
        openStore: async (config) => {
            const created = await createPool(config.postgresUrl);
            const reader = new CatalogDictionaryReader(created, 0);
            return {
                store: new CatalogStore(created),
                readDictionaries: () => reader.readFresh(created),
                close: () => created.end(),
            };
        },
        createEmbeddingClient: (config, apiKey) =>
            new EmbeddingClient({
                baseUrl: config.openrouterBaseUrl,
                apiKey,
                model: config.embeddingModel,
                fetchImpl: fetch,
                sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
                random: Math.random,
            }),
        reportsDir: REPORTS_DIR,
        now: () => new Date(),
        writeReport: async (path, content) => {
            await mkdir(resolve(path, '..'), { recursive: true });
            await writeFile(path, content, 'utf8');
        },
        log: (line) => console.log(line),
        error: (line) => console.error(line),
        debug: process.env.LOG_LEVEL === 'debug',
    };
}

async function main(): Promise<void> {
    const envFile = resolve(BACKEND_DIR, '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    process.exitCode = await runCatalogLoad(process.argv.slice(2), productionDeps());
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === __filename) {
    main().catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
