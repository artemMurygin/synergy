import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../database/postgres/migrator';
import { SeedCatalogSnapshotUseCase } from './application/use-cases/seed-catalog-snapshot.use-case';
import { CATALOG_TABLE_NAMES } from './domain/catalog-plan';
import { countSnapshotRows, type CatalogSnapshot } from './domain/catalog-snapshot';
import { CatalogSnapshotFile } from './infrastructure/persistence/catalog-snapshot-file';
import { CatalogSnapshotStore } from './infrastructure/persistence/catalog-snapshot-store';

const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('Снимок каталога: загрузка в пустую БД и выгрузка', () => {
    const dbName = `catalog_snapshot_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const file = new CatalogSnapshotFile();
    let pool: DatabasePool;
    let client: Client;
    let store: CatalogSnapshotStore;
    let snapshot: CatalogSnapshot;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        store = new CatalogSnapshotStore(pool);
        const read = await file.read();
        if (read === null) throw new Error(`Нет снимка ${file.path}`);
        snapshot = read;
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('сидер заливает снимок в пустой каталог: число строк совпадает', async () => {
        const result = await new SeedCatalogSnapshotUseCase(store, file).execute();

        expect(result.status).toBe('seeded');
        const expected = countSnapshotRows(snapshot);
        for (const table of CATALOG_TABLE_NAMES) {
            const { rows } = await client.query<{ n: string }>(
                `SELECT count(*) AS n FROM ${table}`,
            );
            expect(Number(rows[0].n), table).toBe(expected[table]);
        }
    }, 120_000);

    it('выгрузка залитой БД совпадает со снимком', async () => {
        const exported = await store.exportSnapshot({
            includeEmbeddings: snapshot.hasEmbeddings,
            exportedAt: new Date(snapshot.exportedAt),
        });

        expect(exported.tables).toEqual(snapshot.tables);
    }, 120_000);

    it('поиск по BM25 и вектору работает на залитых документах', async () => {
        const { rows } = await client.query<{ n: string }>(
            `SELECT count(*) AS n FROM search_documents
             WHERE owner_id @@@ pdb.all() AND search_tsv IS NOT NULL`,
        );
        expect(Number(rows[0].n)).toBe(snapshot.tables.search_documents.length);
    });

    it('повторный запуск пропускает непустой каталог', async () => {
        const result = await new SeedCatalogSnapshotUseCase(store, file).execute();

        expect(result).toEqual({ status: 'skipped', reason: 'catalog-not-empty' });
    });
});
