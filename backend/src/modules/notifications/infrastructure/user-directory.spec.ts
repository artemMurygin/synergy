import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { UserDirectory } from './user-directory';

const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('UserDirectory', () => {
    const databaseName = `notifications_dir_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let directory: UserDirectory;

    async function addUser(login: string, role: string, isActive = true): Promise<string> {
        const id = randomUUID();
        await client.query(
            'INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, $3, $4)',
            [id, login, '$argon2id$fake', isActive],
        );
        await client.query(
            'INSERT INTO auth_user_roles (user_id, role_id) SELECT $1, id FROM auth_roles WHERE system_key = $2',
            [id, role],
        );
        return id;
    }

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${databaseName}`);
        await admin.end();
        const databaseUrl = withDatabase(adminUrl ?? '', databaseName);
        await migrate(databaseUrl);
        client = new Client({ connectionString: databaseUrl });
        await client.connect();
        pool = await createPool(databaseUrl);
        directory = new UserDirectory(
            new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } })),
        );
    });

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM auth_user_roles');
        await client.query('DELETE FROM auth_users');
    });

    describe('listActiveAdminIds', () => {
        it('returns only active administrators, ordered by id', async () => {
            const first = await addUser('admin-1', 'admin');
            const second = await addUser('admin-2', 'admin');
            await addUser('admin-dismissed', 'admin', false);
            await addUser('dev', 'developer');

            const ids = await directory.listActiveAdminIds();

            expect(ids).toEqual([first, second].sort());
        });
    });
});
