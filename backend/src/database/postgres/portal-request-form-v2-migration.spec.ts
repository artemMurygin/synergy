import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';
import { migrateBefore } from './testing/migrate-before';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface RequestInput {
    currentProcess?: string;
    desiredOutcome?: string | null;
    dataSources?: string | null;
    companyBenefit?: string | null;
    priorUsed?: boolean | null;
    priorDetails?: string | null;
}

const FULL: RequestInput = {
    desiredOutcome: 'результат',
    dataSources: 'источники',
    companyBenefit: 'польза',
    priorUsed: false,
};

describe.skipIf(adminUrl === undefined)('044_portal_request_form_v2 migration', () => {
    const dbName = `portal_form_v2_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let authorId: string;
    let legacyRequestId: string;

    const query = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const insertRequest = async (input: RequestInput = {}): Promise<string> => {
        const rows = await query(
            `INSERT INTO portal_requests
                 (author_id, title, current_process, desired_outcome, data_sources,
                  company_benefit, prior_usage_used, prior_usage_details,
                  frequency_count, frequency_period, minutes_per_run, people_count)
             VALUES ($1, 'идея', $2, $3, $4, $5, $6, $7, 1, 'day', 10, 1) RETURNING id`,
            [
                authorId,
                input.currentProcess ?? 'как сейчас',
                input.desiredOutcome ?? null,
                input.dataSources ?? null,
                input.companyBenefit ?? null,
                input.priorUsed ?? null,
                input.priorDetails ?? null,
            ],
        );
        return String(rows[0]?.id);
    };

    const insertFile = async (
        columns: { kind?: string; pinnedAt?: Date | null; expiresAt?: Date | null } = {},
    ): Promise<string> => {
        const rows = await query(
            `INSERT INTO stored_file
                 (owner_id, original_name, media_type, kind, size_bytes, storage_key,
                  pinned_at, expires_at, uploaded_at)
             VALUES ($1, 'a.png', 'image/png', $2, 10, $3, $4, $5, now())
             RETURNING id`,
            [
                authorId,
                columns.kind ?? 'document',
                `key-${randomUUID()}`,
                columns.pinnedAt ?? null,
                'expiresAt' in columns ? columns.expiresAt : new Date(Date.now() + 86_400_000),
            ],
        );
        return String(rows[0]?.id);
    };

    const attach = async (requestId: string, fileId: string, position: number): Promise<void> => {
        await query(
            `INSERT INTO portal_request_attachments (request_id, file_id, position)
             VALUES ($1, $2, $3)`,
            [requestId, fileId, position],
        );
    };

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);

        await migrateBefore(dbUrl, '044');
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        const [user] = await query(
            `INSERT INTO auth_users (login, password_hash) VALUES ('author', 'hash') RETURNING id`,
        );
        authorId = String(user.id);
        const [legacy] = await query(
            `INSERT INTO portal_requests
                 (author_id, title, description, frequency_count, frequency_period,
                  minutes_per_run, people_count)
             VALUES ($1, 'старая', 'прежнее описание', 1, 'week', 5, 2) RETURNING id`,
            [authorId],
        );
        legacyRequestId = String(legacy.id);

        await migrate(dbUrl);
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    describe('portal_requests', () => {
        it('keeps the old description as current_process with empty v2 columns', async () => {
            const [row] = await query(
                `SELECT current_process, desired_outcome, data_sources, company_benefit,
                        prior_usage_used, prior_usage_details
                 FROM portal_requests WHERE id = $1`,
                [legacyRequestId],
            );

            expect(row).toEqual({
                current_process: 'прежнее описание',
                desired_outcome: null,
                data_sources: null,
                company_benefit: null,
                prior_usage_used: null,
                prior_usage_details: null,
            });
        });

        it('accepts a request without v2 fields', async () => {
            await expect(insertRequest()).resolves.toBeTypeOf('string');
        });

        it('accepts a full v2 form with prior_usage_used = false', async () => {
            await expect(insertRequest(FULL)).resolves.toBeTypeOf('string');
        });

        it('accepts prior_usage_used = true with details', async () => {
            await expect(
                insertRequest({ ...FULL, priorUsed: true, priorDetails: 'пробовали' }),
            ).resolves.toBeTypeOf('string');
        });

        it('rejects a partial v2 form', async () => {
            await expect(insertRequest({ desiredOutcome: 'результат' })).rejects.toThrow(
                /check constraint/,
            );
        });

        it('rejects a v2 form without prior_usage_used', async () => {
            await expect(insertRequest({ ...FULL, priorUsed: null })).rejects.toThrow(
                /check constraint/,
            );
        });

        it('rejects prior_usage_used = false with details', async () => {
            await expect(
                insertRequest({ ...FULL, priorUsed: false, priorDetails: 'лишнее' }),
            ).rejects.toThrow(/check constraint/);
        });

        it('rejects prior_usage_used = true without details', async () => {
            await expect(insertRequest({ ...FULL, priorUsed: true })).rejects.toThrow(
                /check constraint/,
            );
        });

        it.each([
            ['desired_outcome', { ...FULL, desiredOutcome: '   ' }],
            ['data_sources', { ...FULL, dataSources: '' }],
            ['company_benefit', { ...FULL, companyBenefit: ' \n' }],
            ['prior_usage_details', { ...FULL, priorUsed: true, priorDetails: '  ' }],
        ])('rejects a blank %s', async (_name, input) => {
            await expect(insertRequest(input)).rejects.toThrow(/check constraint/);
        });
    });

    describe('portal_request_attachments', () => {
        it('rejects the same file in a second request', async () => {
            const fileId = await insertFile();
            await attach(await insertRequest(), fileId, 0);

            await expect(attach(await insertRequest(), fileId, 0)).rejects.toThrow(/duplicate key/);
        });

        it('rejects two files at the same position of one request', async () => {
            const requestId = await insertRequest();
            await attach(requestId, await insertFile(), 0);

            await expect(attach(requestId, await insertFile(), 0)).rejects.toThrow(/duplicate key/);
        });

        it('rejects an unknown file', async () => {
            await expect(attach(await insertRequest(), randomUUID(), 0)).rejects.toThrow(
                /foreign key/,
            );
        });

        it('removes attachments together with the request', async () => {
            const requestId = await insertRequest();
            const fileId = await insertFile();
            await attach(requestId, fileId, 0);

            await query('DELETE FROM portal_requests WHERE id = $1', [requestId]);

            const rows = await query(
                'SELECT 1 FROM portal_request_attachments WHERE request_id = $1',
                [requestId],
            );
            expect(rows).toHaveLength(0);
            const files = await query('SELECT 1 FROM stored_file WHERE id = $1', [fileId]);
            expect(files).toHaveLength(1);
        });
    });

    describe('stored_file', () => {
        it('accepts the image kind', async () => {
            await expect(insertFile({ kind: 'image' })).resolves.toBeTypeOf('string');
        });

        it('rejects an unknown kind', async () => {
            await expect(insertFile({ kind: 'video' })).rejects.toThrow(/check constraint/);
        });

        it('accepts a pinned file without any retention date', async () => {
            await expect(insertFile({ pinnedAt: new Date(), expiresAt: null })).resolves.toBeTypeOf(
                'string',
            );
        });

        it('rejects a pinned file with expires_at', async () => {
            await expect(
                insertFile({ pinnedAt: new Date(), expiresAt: new Date(Date.now() + 1000) }),
            ).rejects.toThrow(/check constraint/);
        });

        it('rejects an unpinned file without any retention date', async () => {
            await expect(insertFile({ expiresAt: null })).rejects.toThrow(/check constraint/);
        });
    });
});
