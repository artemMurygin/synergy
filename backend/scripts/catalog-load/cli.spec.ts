import { describe, expect, it, vi } from 'vitest';
import coursesGridJson from '../../src/modules/price-policy-rag/application/fixtures/courses.grid.json';
import programsGridJson from '../../src/modules/price-policy-rag/application/fixtures/programs.grid.json';
import qualificationGridJson from '../../src/modules/price-policy-rag/application/fixtures/qualification.grid.json';
import {
    FakeEmbeddingClient,
    InMemoryCatalogSource,
    InMemoryCatalogStore,
} from '../../src/modules/price-policy-rag/application/test-doubles';
import {
    catalogDictionariesFromSeed,
    createCatalogDictionaries,
    type CatalogDictionaries,
} from '../../src/modules/price-policy-rag/domain/catalog-dictionaries';
import type { SourceGrid } from '../../src/modules/price-policy-rag/domain/catalog-source';
import { PRICE_POLICY_RAG_CONFIG } from '../../src/modules/price-policy-rag/price-policy-rag.config';
import { DEFAULT_EMBEDDING_MODEL, runCatalogLoad, type CliConfig, type CliDeps } from './cli';

describe('catalog-load model', () => {
    it('takes the embedding model from PRICE_POLICY_RAG_CONFIG.base', () => {
        expect(DEFAULT_EMBEDDING_MODEL).toBe(PRICE_POLICY_RAG_CONFIG.base.embeddingModel);
        expect(DEFAULT_EMBEDDING_MODEL).toBe('openai/text-embedding-3-small');
    });
});

const programs: SourceGrid = programsGridJson;
const courses: SourceGrid = coursesGridJson;
const qualification: SourceGrid = qualificationGridJson;

interface Harness {
    deps: CliDeps;
    store: InMemoryCatalogStore;
    source: InMemoryCatalogSource;
    client: FakeEmbeddingClient;
    logs: string[];
    errors: string[];
    reports: { path: string; content: string }[];
    openStore: ReturnType<typeof vi.fn>;
    readDictionaries: ReturnType<typeof vi.fn>;
    /** Порядок обращений: readDictionaries против чтения источника. */
    order: string[];
    createClient: ReturnType<typeof vi.fn>;
    closed: () => number;
}

function harness(
    config: Partial<CliConfig> = {},
    grids = { programs, courses, qualificationProjects: qualification },
): Harness {
    const store = new InMemoryCatalogStore();
    const source = new InMemoryCatalogSource(grids);
    const client = new FakeEmbeddingClient();
    const logs: string[] = [];
    const errors: string[] = [];
    const reports: { path: string; content: string }[] = [];
    let closed = 0;
    const order: string[] = [];
    const readDictionaries = vi.fn((): Promise<CatalogDictionaries> => {
        order.push('dictionaries');
        return Promise.resolve(catalogDictionariesFromSeed());
    });
    const openStore = vi.fn(() =>
        Promise.resolve({
            store,
            readDictionaries,
            close: () => {
                closed += 1;
                return Promise.resolve();
            },
        }),
    );
    const createClient = vi.fn(() => client);
    const deps: CliDeps = {
        loadConfig: () => ({
            postgresUrl: 'postgresql://x',
            openrouterApiKey: 'key',
            openrouterBaseUrl: 'https://openrouter.test/api/v1',
            embeddingModel: 'openai/text-embedding-3-small',
            ...config,
        }),
        createSource: () => {
            const readPrograms = source.readPrograms.bind(source);
            source.readPrograms = () => {
                order.push('source');
                return readPrograms();
            };
            return source;
        },
        openStore,
        createEmbeddingClient: createClient,
        reportsDir: '/reports',
        now: () => new Date('2026-11-22T10:20:30.456Z'),
        writeReport: (path, content) => {
            reports.push({ path, content });
            return Promise.resolve();
        },
        log: (line) => logs.push(line),
        error: (line) => errors.push(line),
    };
    return {
        deps,
        store,
        source,
        client,
        logs,
        errors,
        reports,
        openStore,
        readDictionaries,
        order,
        createClient,
        closed: () => closed,
    };
}

describe('runCatalogLoad', () => {
    it('неизвестный флаг: код 1 до чтения источников', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--force'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain('--force');
        expect(h.source.reads.programs).toBe(0);
    });

    it('--embeddings-only с --replace: код 1, источники не читаются', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--embeddings-only', '--replace'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain('несовместим');
        expect(h.source.reads.programs).toBe(0);
        expect(h.openStore).not.toHaveBeenCalled();
    });

    it('--dry-run: не открывает хранилище и клиент эмбеддингов, пишет отчёт <ISO>-dry-run.json, код 0', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(0);
        expect(h.openStore).not.toHaveBeenCalled();
        expect(h.createClient).not.toHaveBeenCalled();
        expect(h.reports).toHaveLength(1);
        expect(h.reports[0]?.path).toBe('/reports/2026-11-22T10-20-30-456Z-dry-run.json');
        const parsed: unknown = JSON.parse(h.reports[0]?.content ?? '');
        expect(parsed).toMatchObject({ mode: 'dry-run' });
        expect(h.logs.join('\n')).toContain('Таблицы');
    });

    it('load и replace читают справочники из БД до чтения источника', async () => {
        for (const argv of [[], ['--replace']]) {
            const h = harness();
            expect(await runCatalogLoad([...argv, '--skip-embeddings'], h.deps)).toBe(0);
            expect(h.readDictionaries).toHaveBeenCalledTimes(1);
            expect(h.order).toEqual(['dictionaries', 'source']);
        }
    });

    it('справочники из БД попадают в документы плана', async () => {
        const h = harness();
        const seed = catalogDictionariesFromSeed();
        h.readDictionaries.mockResolvedValue(
            createCatalogDictionaries({
                ...seed,
                programLevels: seed.programLevels.map((v) =>
                    v.code === 'БАК' ? { ...v, name: 'Бакалавр-БД' } : v,
                ),
            }),
        );
        expect(await runCatalogLoad(['--skip-embeddings'], h.deps)).toBe(0);
        expect(
            h.store.plan?.searchDocuments.some((d) => d.summary.includes('Уровень: Бакалавр-БД')),
        ).toBe(true);
    });

    it('--dry-run строит план из seed-справочников и не читает БД', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(0);
        expect(h.readDictionaries).not.toHaveBeenCalled();
        expect(h.order).toEqual(['source']);
    });

    it('--dry-run не требует конфигурации БД (loadConfig не вызывается)', async () => {
        const h = harness();
        h.deps.loadConfig = () => {
            throw new Error('не должен вызываться');
        };
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(0);
    });

    it('загрузка в пустую БД: пишет данные, считает эмбеддинги, код 0, пул закрыт', async () => {
        const h = harness();
        expect(await runCatalogLoad([], h.deps)).toBe(0);
        expect(h.client.batches.length).toBeGreaterThan(0);
        expect(h.reports[0]?.path).toContain('-load.json');
        expect(h.logs.join('\n')).toContain('Эмбеддинги');
        expect(h.closed()).toBe(1);
    });

    it('--skip-embeddings: клиент не создаётся', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--skip-embeddings'], h.deps)).toBe(0);
        expect(h.createClient).not.toHaveBeenCalled();
    });

    it('непустая БД без --replace: код 2, сообщение про --replace', async () => {
        const h = harness();
        expect(await runCatalogLoad([], h.deps)).toBe(0);
        h.errors.length = 0;
        expect(await runCatalogLoad([], h.deps)).toBe(2);
        expect(h.errors.join('\n')).toContain('--replace');
        // с --replace проходит
        expect(await runCatalogLoad(['--replace', '--skip-embeddings'], h.deps)).toBe(0);
    });

    it('нет OPENROUTER_API_KEY: данные записаны, код 1, подсказка про --embeddings-only', async () => {
        const h = harness({ openrouterApiKey: undefined });
        expect(await runCatalogLoad([], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain(
            'OPENROUTER_API_KEY не задан, досчитайте эмбеддинги через --embeddings-only',
        );
        expect((await h.store.countCatalogRows()).programs).toBeGreaterThan(0);
        expect(h.reports).toHaveLength(1);
    });

    it('--embeddings-only: источники не читаются, досчитывает эмбеддинги, код 0', async () => {
        const h = harness();
        expect(await runCatalogLoad(['--skip-embeddings'], h.deps)).toBe(0);
        expect(await runCatalogLoad(['--embeddings-only'], h.deps)).toBe(0);
        expect(h.source.reads.programs).toBe(1);
        expect(h.client.batches.length).toBeGreaterThan(0);
        expect(h.reports.at(-1)?.path).toContain('-embeddings-only.json');
    });

    it('--embeddings-only без ключа: код 1', async () => {
        const h = harness({ openrouterApiKey: undefined });
        expect(await runCatalogLoad(['--embeddings-only'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain('OPENROUTER_API_KEY не задан');
    });

    it('ошибка эмбеддингов: код 1, данные не откатываются', async () => {
        const h = harness();
        const failing = new FakeEmbeddingClient({ failOnCalls: [1] });
        h.deps.createEmbeddingClient = () => failing;
        expect(await runCatalogLoad([], h.deps)).toBe(1);
        expect((await h.store.countCatalogRows()).programs).toBeGreaterThan(0);
    });

    it('ошибка валидации (нет колонки): код 1, сообщение без стека', async () => {
        const h = harness(
            {},
            { programs: { rows: [] }, courses, qualificationProjects: qualification },
        );
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).not.toContain('    at ');
    });

    it('сбой источника: код 1', async () => {
        const h = harness();
        h.deps.createSource = () => {
            throw new Error('Не заданы GOOGLE_SERVICE_ACCOUNT_EMAIL');
        };
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain('GOOGLE_SERVICE_ACCOUNT_EMAIL');
    });

    describe('отчёт пишется при каждом неудачном прогоне', () => {
        interface FailedReport {
            mode: string;
            status: string;
            error?: { name: string; message: string };
        }
        const parse = (h: Harness): FailedReport =>
            JSON.parse(h.reports.at(-1)?.content ?? '') as FailedReport;

        it('каталог не пуст: код 2, status failed, CatalogNotEmptyError, ошибка выведена один раз', async () => {
            const h = harness();
            await runCatalogLoad(['--skip-embeddings'], h.deps);
            h.reports.length = 0;
            h.logs.length = 0;
            expect(await runCatalogLoad([], h.deps)).toBe(2);
            expect(h.reports).toHaveLength(1);
            expect(parse(h)).toMatchObject({
                mode: 'load',
                status: 'failed',
                error: { name: 'CatalogNotEmptyError' },
            });
            const all = [...h.errors, ...h.logs].filter((line) => line.includes('--replace'));
            expect(all).toHaveLength(1);
        });

        it('отметки ручных правок без --overwrite-edits: код 2, каталог не изменён, сообщение с числом и флагом', async () => {
            const h = harness();
            await runCatalogLoad(['--skip-embeddings'], h.deps);
            h.store.manualEditMarks = 3;
            h.reports.length = 0;
            const writes = h.store.writeCalls;
            expect(await runCatalogLoad(['--replace', '--skip-embeddings'], h.deps)).toBe(2);
            expect(h.store.writeCalls).toBe(writes);
            const message = h.errors.join('\n');
            expect(message).toContain('3');
            expect(message).toContain('--overwrite-edits');
            expect(parse(h)).toMatchObject({
                mode: 'replace',
                status: 'failed',
                error: { name: 'CatalogHasManualEditsError' },
            });
        });

        it('--replace --overwrite-edits: перезаливка проходит, отметки сброшены', async () => {
            const h = harness();
            await runCatalogLoad(['--skip-embeddings'], h.deps);
            h.store.manualEditMarks = 3;
            expect(
                await runCatalogLoad(['--replace', '--overwrite-edits', '--skip-embeddings'], h.deps),
            ).toBe(0);
            expect(h.store.manualEditMarks).toBe(0);
        });

        it('нет колонки: код 1, status failed', async () => {
            const h = harness(
                {},
                { programs: { rows: [] }, courses, qualificationProjects: qualification },
            );
            expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(1);
            expect(h.reports).toHaveLength(1);
            expect(parse(h)).toMatchObject({ mode: 'dry-run', status: 'failed' });
        });

        it('сбой источника: код 1, status failed, текст ошибки', async () => {
            const h = harness();
            h.deps.createSource = () => {
                throw new Error('нет ключа');
            };
            expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(1);
            expect(h.reports).toHaveLength(1);
            expect(parse(h)).toMatchObject({
                mode: 'dry-run',
                status: 'failed',
                error: { message: 'нет ключа' },
            });
        });

        it('--embeddings-only без ключа: код 1, status failed', async () => {
            const h = harness({ openrouterApiKey: undefined });
            expect(await runCatalogLoad(['--embeddings-only'], h.deps)).toBe(1);
            expect(h.reports).toHaveLength(1);
            expect(parse(h)).toMatchObject({ mode: 'embeddings-only', status: 'failed' });
        });

        it('успешный прогон: status ok', async () => {
            const h = harness();
            expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(0);
            expect(parse(h)).toMatchObject({ mode: 'dry-run', status: 'ok' });
        });
    });

    it('сбой выборки документов для эмбеддингов: отчёт с записанными строками, remaining неизвестен (null)', async () => {
        const h = harness();
        h.store.findDocumentsWithoutEmbedding = () => Promise.reject(new Error('БД упала'));
        expect(await runCatalogLoad([], h.deps)).toBe(1);
        expect(h.reports).toHaveLength(1);
        const parsed = JSON.parse(h.reports[0]?.content ?? '') as {
            status: string;
            tables: { programs: { written: number } };
            embeddings: { computed: number; remaining: number | null; error: string };
        };
        expect(parsed.tables.programs.written).toBeGreaterThan(0);
        expect(parsed.status).toBe('failed');
        expect(parsed.embeddings).toMatchObject({
            computed: 0,
            remaining: null,
            error: 'БД упала',
        });
        const out = h.logs.join('\n');
        expect(out).toContain('не посчитано неизвестно');
        expect(out).toContain('ошибка: БД упала');
        expect(out).toContain('--embeddings-only');
    });

    it('сбой создания клиента эмбеддингов: remaining равен числу документов без эмбеддинга', async () => {
        const h = harness();
        h.deps.createEmbeddingClient = () => {
            throw new Error('клиент не создан');
        };
        expect(await runCatalogLoad([], h.deps)).toBe(1);
        const pending = (
            await h.store.findDocumentsWithoutEmbedding('openai/text-embedding-3-small')
        ).length;
        expect(pending).toBeGreaterThan(0);
        const parsed = JSON.parse(h.reports.at(-1)?.content ?? '') as {
            embeddings: { computed: number; remaining: number | null; error: string };
        };
        expect(parsed.embeddings).toMatchObject({
            computed: 0,
            remaining: pending,
            error: 'клиент не создан',
        });
        const out = h.logs.join('\n');
        expect(out).toContain(`не посчитано ${String(pending)}`);
        expect(out).toContain('ошибка: клиент не создан');
        expect(out).toContain('--embeddings-only');
    });
});
