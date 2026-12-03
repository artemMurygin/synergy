import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../database/postgres/migrator';
import { catalogDictionariesFromSeed } from '../../../domain/catalog-dictionaries';
import { CatalogDictionaryReader } from '../../../infrastructure/persistence/catalog-dictionary-reader';

// Интеграционный тест: нужна PostgreSQL (PROGRAMS_ETL_TEST_ADMIN_URL), иначе пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined || adminUrl === '')('CatalogDictionaryReader (БД)', () => {
    const dbName = `dict_reader_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const TTL = 30_000;
    let client: Client;
    let pool: DatabasePool;
    let calls = 0;
    let clock = 0;
    let reader: CatalogDictionaryReader;

    const renameLevel = async (name: string): Promise<void> => {
        await client.query(`UPDATE program_levels SET name = $1 WHERE code = 'БАК'`, [name]);
    };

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
        const counting = new Proxy(pool, {
            get(target, prop, receiver) {
                const value = Reflect.get(target, prop, receiver) as unknown;
                if (prop === 'any' && typeof value === 'function') {
                    return (...args: unknown[]) => {
                        calls += 1;
                        return (value as (...a: unknown[]) => unknown).apply(target, args);
                    };
                }
                return typeof value === 'function'
                    ? (value as (...a: unknown[]) => unknown).bind(target)
                    : value;
            },
        });
        reader = new CatalogDictionaryReader(counting, TTL, () => clock);
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('читает справочники после миграций: совпадают с seed, группы форм на месте', async () => {
        const fresh = await reader.readFresh(pool);
        const seed = catalogDictionariesFromSeed();
        expect(fresh.codes).toEqual(seed.codes);
        expect(fresh.nameByCode).toEqual(seed.nameByCode);
        expect(fresh.orderByCode).toEqual(seed.orderByCode);
        expect(fresh.formatGroups).toEqual(seed.formatGroups);
        expect(
            fresh.studyFormats
                .find((f) => f.code === 'pvo_full')
                ?.groups.slice()
                .sort(),
        ).toEqual(['evening_weekend', 'offline']);
        expect(fresh.studyFormats.find((f) => f.code === 'tf')?.groups).toEqual([]);
        expect(typeof fresh.programLevels[0].id).toBe('number');
    });

    it('read(): второй вызов в пределах TTL не ходит в БД, после TTL ходит', async () => {
        calls = 0;
        clock = 1_000;
        const first = await reader.read();
        expect(calls).toBe(1);
        await renameLevel('Бакалавриат (правка)');
        clock = 1_000 + TTL - 1;
        const cached = await reader.read();
        expect(calls).toBe(1);
        expect(cached.nameByCode.programLevels['БАК']).toBe(first.nameByCode.programLevels['БАК']);
        clock = 1_000 + TTL;
        const refreshed = await reader.read();
        expect(calls).toBe(2);
        expect(refreshed.nameByCode.programLevels['БАК']).toBe('Бакалавриат (правка)');
    });

    it('readFresh видит изменение сразу и не использует кеш', async () => {
        await reader.read();
        await renameLevel('Бакалавриат (ещё правка)');
        const fresh = await reader.readFresh(pool);
        expect(fresh.nameByCode.programLevels['БАК']).toBe('Бакалавриат (ещё правка)');
    });

    it('readFresh внутри транзакции видит её незакоммиченные изменения', async () => {
        await pool.transaction(async (tx) => {
            await tx.query(
                sql.unsafe`UPDATE program_levels SET name = 'в транзакции' WHERE code = 'БАК'`,
            );
            const fresh = await reader.readFresh(tx);
            expect(fresh.nameByCode.programLevels['БАК']).toBe('в транзакции');
        });
    });
});
