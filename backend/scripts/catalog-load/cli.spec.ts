import { describe, expect, it, vi } from 'vitest';
import coursesGridJson from '../../src/modules/price-policy-rag/application/fixtures/courses.grid.json';
import programsGridJson from '../../src/modules/price-policy-rag/application/fixtures/programs.grid.json';
import qualificationGridJson from '../../src/modules/price-policy-rag/application/fixtures/qualification.grid.json';
import {
    FakeEmbeddingClient,
    InMemoryCatalogSource,
    InMemoryCatalogStore,
} from '../../src/modules/price-policy-rag/application/test-doubles';
import type { SourceGrid } from '../../src/modules/price-policy-rag/domain/catalog-source';
import { runCatalogLoad, type CliConfig, type CliDeps } from './cli';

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
    const openStore = vi.fn(() =>
        Promise.resolve({
            store,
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
        createSource: () => source,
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
            throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY_FILE не задан');
        };
        expect(await runCatalogLoad(['--dry-run'], h.deps)).toBe(1);
        expect(h.errors.join('\n')).toContain('GOOGLE_SERVICE_ACCOUNT_KEY_FILE');
    });

    it('отчёт пишется при каждом неудачном прогоне', async () => {
        // CatalogNotEmptyError (код 2)
        const notEmpty = harness();
        await runCatalogLoad(['--skip-embeddings'], notEmpty.deps);
        notEmpty.reports.length = 0;
        expect(await runCatalogLoad([], notEmpty.deps)).toBe(2);
        expect(notEmpty.reports).toHaveLength(1);
        expect(notEmpty.reports[0]?.content).toContain('CatalogNotEmptyError');

        // нет колонки
        const missing = harness(
            {},
            { programs: { rows: [] }, courses, qualificationProjects: qualification },
        );
        expect(await runCatalogLoad(['--dry-run'], missing.deps)).toBe(1);
        expect(missing.reports).toHaveLength(1);

        // сбой источника
        const broken = harness();
        broken.deps.createSource = () => {
            throw new Error('нет ключа');
        };
        expect(await runCatalogLoad(['--dry-run'], broken.deps)).toBe(1);
        expect(broken.reports).toHaveLength(1);

        // --embeddings-only без ключа
        const noKey = harness({ openrouterApiKey: undefined });
        expect(await runCatalogLoad(['--embeddings-only'], noKey.deps)).toBe(1);
        expect(noKey.reports).toHaveLength(1);
    });

    it('сбой выборки документов для эмбеддингов: отчёт с записанными строками сохранён', async () => {
        const h = harness();
        h.store.findDocumentsWithoutEmbedding = () => Promise.reject(new Error('БД упала'));
        expect(await runCatalogLoad([], h.deps)).toBe(1);
        expect(h.reports).toHaveLength(1);
        expect(h.reports[0]?.content).toContain('БД упала');
        expect(h.reports[0]?.content).toContain('written');
    });
});
