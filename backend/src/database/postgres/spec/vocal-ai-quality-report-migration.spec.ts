import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../migrator';

// Интеграционный тест: нужна PostgreSQL. Админский URL задаётся через PROGRAMS_ETL_TEST_ADMIN_URL.
// Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('061_vocal_ai_daily_quality_reports migration', () => {
    const dbName = `vocal_qr_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const insertReport = (date: string, status = 'pending'): Promise<unknown> =>
        client.query(
            `INSERT INTO vocal_ai_quality_reports
                (report_date, report_month, project_id, period_from, period_to, company_score, calls, status)
             VALUES ($1, '2026-12-01', '515', '2026-12-01T00:00:00+03', '2026-12-07T09:00:00+03', 76.3, 10, $2)`,
            [date, status],
        );

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
    }, 120_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM vocal_ai_quality_reports');
    });

    it('rejects a second report for the same date with 23505', async () => {
        await insertReport('2026-12-07');
        await expect(insertReport('2026-12-07')).rejects.toMatchObject({ code: '23505' });
    });

    it.each(['pending', 'sending', 'sent', 'failed', 'skipped'])('accepts status %s', async (s) => {
        await expect(insertReport('2026-12-07', s)).resolves.toBeDefined();
    });

    it('rejects an unknown status with 23514', async () => {
        await expect(insertReport('2026-12-07', 'done')).rejects.toMatchObject({ code: '23514' });
    });

    it('has nullable delivery columns and created_at default', async () => {
        await insertReport('2026-12-07');
        const { rows } = await client.query<{ created_at: unknown }>(
            `SELECT reserved_at, sent_at, message_id, failure_reason, created_at
             FROM vocal_ai_quality_reports`,
        );
        expect(rows[0]).toMatchObject({
            reserved_at: null,
            sent_at: null,
            message_id: null,
            failure_reason: null,
        });
        expect(rows[0].created_at).toBeInstanceOf(Date);
    });

    it('has index on (report_month, report_date)', async () => {
        const { rows } = await client.query<{ indexdef: string }>(
            `SELECT indexdef FROM pg_indexes WHERE tablename = 'vocal_ai_quality_reports'`,
        );
        expect(rows.some((r) => r.indexdef.includes('(report_month, report_date)'))).toBe(true);
    });

    it('rejects a department row without a report with 23503', async () => {
        await expect(
            client.query(
                `INSERT INTO vocal_ai_quality_report_departments
                    (report_date, department_key, label, score, calls)
                 VALUES ('2026-12-07', '10', 'ОП 10', 80.0, 3)`,
            ),
        ).rejects.toMatchObject({ code: '23503' });
    });

    it('rejects a duplicate department key per date with 23505', async () => {
        await insertReport('2026-12-07');
        const insert = (): Promise<unknown> =>
            client.query(
                `INSERT INTO vocal_ai_quality_report_departments
                    (report_date, department_key, label, score, calls)
                 VALUES ('2026-12-07', '10', 'ОП 10', 80.0, 3)`,
            );
        await insert();
        await expect(insert()).rejects.toMatchObject({ code: '23505' });
    });

    it('cascades department deletion with the report', async () => {
        await insertReport('2026-12-07');
        await client.query(
            `INSERT INTO vocal_ai_quality_report_departments
                (report_date, department_key, label, score, calls)
             VALUES ('2026-12-07', '10', 'ОП 10', 80.0, 3)`,
        );
        await client.query('DELETE FROM vocal_ai_quality_reports');
        const { rows } = await client.query('SELECT 1 FROM vocal_ai_quality_report_departments');
        expect(rows).toHaveLength(0);
    });
});
