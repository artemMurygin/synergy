import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { migrate } from '../../../../database/postgres/migrator';

/** Адрес администратора PostgreSQL для интеграционных тестов; без него DB-тесты пропускаются. */
export const TEST_ADMIN_URL = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

export const hasTestDatabase = TEST_ADMIN_URL !== undefined && TEST_ADMIN_URL !== '';

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

export interface TestDatabase {
    readonly pool: DatabasePool;
    /** Прямое соединение для подготовки данных. */
    readonly client: Client;
    drop(): Promise<void>;
}

/** Создаёт отдельную базу с применёнными миграциями. */
export async function createTestDatabase(prefix: string): Promise<TestDatabase> {
    const dbName = `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = new Client({ connectionString: TEST_ADMIN_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const dbUrl = withDatabase(TEST_ADMIN_URL ?? '', dbName);
    await migrate(dbUrl);
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    const pool = await createPool(dbUrl);
    return {
        pool,
        client,
        async drop() {
            await pool.end();
            await client.end();
            const cleanup = new Client({ connectionString: TEST_ADMIN_URL });
            await cleanup.connect();
            await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
            await cleanup.end();
        },
    };
}
