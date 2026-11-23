import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('046_auth_password_reset_requests migration', () => {
    const dbName = `auth_pwr_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let adminUserId: string;
    const at = new Date('2026-05-01T10:00:00.000Z');

    const query = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const createUser = async (): Promise<string> =>
        String(
            (
                await query(
                    `INSERT INTO auth_users (login, password_hash) VALUES ($1, 'x') RETURNING id`,
                    [`u_${randomUUID().slice(0, 8)}`],
                )
            )[0]?.id,
        );

    const insertRequest = (
        userId: string,
        extra: { status?: string; closedAt?: Date | null; closedBy?: string | null } = {},
    ): Promise<unknown> => {
        const status = extra.status ?? 'open';
        return query(
            `INSERT INTO auth_password_reset_requests
                (id, user_id, status, comment, created_at, last_requested_at, closed_at, closed_by)
             VALUES ($1, $2, $3, NULL, $4, $4, $5, $6)`,
            [
                randomUUID(),
                userId,
                status,
                at,
                extra.closedAt === undefined ? (status === 'open' ? null : at) : extra.closedAt,
                extra.closedBy ?? null,
            ],
        );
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
        adminUserId = await createUser();
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('rejects a second open request of the same employee', async () => {
        const userId = await createUser();
        await insertRequest(userId);
        await expect(insertRequest(userId)).rejects.toThrow(/unique constraint/);
    });

    it('allows an open request next to closed ones and open requests of other employees', async () => {
        const userId = await createUser();
        await insertRequest(userId, { status: 'cancelled' });
        await insertRequest(userId, { status: 'rejected', closedBy: adminUserId });
        await expect(insertRequest(userId)).resolves.toBeDefined();
        await expect(insertRequest(await createUser())).resolves.toBeDefined();
    });

    it('rejects an unknown status', async () => {
        const userId = await createUser();
        await expect(insertRequest(userId, { status: 'pending', closedAt: null })).rejects.toThrow(
            /check constraint/,
        );
    });

    it('requires closed_by for completed and rejected, forbids it for open and cancelled', async () => {
        const userId = await createUser();
        await expect(insertRequest(userId, { status: 'rejected' })).rejects.toThrow(
            /check constraint/,
        );
        await expect(insertRequest(userId, { status: 'completed' })).rejects.toThrow(
            /check constraint/,
        );
        await expect(
            insertRequest(userId, { status: 'cancelled', closedBy: adminUserId }),
        ).rejects.toThrow(/check constraint/);
        await expect(
            insertRequest(userId, { status: 'open', closedBy: adminUserId }),
        ).rejects.toThrow(/check constraint/);
        await expect(
            insertRequest(userId, { status: 'completed', closedBy: adminUserId }),
        ).resolves.toBeDefined();
    });

    it('requires closed_at exactly for closed requests', async () => {
        const userId = await createUser();
        await expect(
            insertRequest(userId, { status: 'cancelled', closedAt: null }),
        ).rejects.toThrow(/check constraint/);
        await expect(insertRequest(userId, { status: 'open', closedAt: at })).rejects.toThrow(
            /check constraint/,
        );
    });

    it('has the status index and rolls back with the documented DROP', async () => {
        const rows = await query(
            `SELECT indexdef FROM pg_indexes WHERE tablename = 'auth_password_reset_requests'`,
        );
        expect(rows.map((row) => String(row.indexdef)).join('\n')).toMatch(
            /\(status, created_at\)/,
        );
        await query('DROP TABLE auth_password_reset_requests');
        expect(
            await query(`SELECT 1 FROM pg_tables WHERE tablename = 'auth_password_reset_requests'`),
        ).toHaveLength(0);
    });
});
