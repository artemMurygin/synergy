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

const HEAD = '11111111-1111-4111-8111-111111111111';

describe.skipIf(adminUrl === undefined)('063_vocal_ai_personal_quality_reports migration', () => {
    const dbName = `vocal_pr_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const insertReport = (date: string, department = 'd1', status = 'pending'): Promise<unknown> =>
        client.query(
            `INSERT INTO vocal_ai_personal_reports
                (report_date, department_id, department_name, head_user_id, report_month,
                 period_from, period_to, day_from, day_to, parts, status)
             VALUES ($1, $2, 'Отдел', $3, '2026-12-01', '2026-12-01T00:00:00+03',
                     '2026-12-08T09:00:00+03', '2026-12-07T00:00:00+03', '2026-12-08T00:00:00+03',
                     ARRAY['часть'], $4)`,
            [date, department, HEAD, status],
        );

    const insertEmployee = (
        date: string,
        department: string,
        key: string,
        phrasing = 'llm',
        month = '2026-12-01',
    ): Promise<unknown> =>
        client.query(
            `INSERT INTO vocal_ai_personal_report_employees
                (report_date, department_id, employee_key, full_name, report_month, score,
                 calls_period, calls_day, phrasing)
             VALUES ($1, $2, $3, 'Иван', $5, 80.5, 10, 2, $4)`,
            [date, department, key, phrasing, month],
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
        await client.query('DELETE FROM vocal_ai_personal_reports');
    });

    it('rejects a second report for the same date and department with 23505', async () => {
        await insertReport('2026-12-08');
        await expect(insertReport('2026-12-08')).rejects.toMatchObject({ code: '23505' });
    });

    it('allows the same date for another department', async () => {
        await insertReport('2026-12-08', 'd1');
        await expect(insertReport('2026-12-08', 'd2')).resolves.toBeDefined();
    });

    it.each(['pending', 'sending', 'sent', 'failed', 'skipped'])('accepts status %s', async (s) => {
        await expect(insertReport('2026-12-08', 'd1', s)).resolves.toBeDefined();
    });

    it('rejects an unknown status with 23514', async () => {
        await expect(insertReport('2026-12-08', 'd1', 'done')).rejects.toMatchObject({
            code: '23514',
        });
    });

    it('has defaults for delivery columns', async () => {
        await insertReport('2026-12-08');
        const { rows } = await client.query<{ created_at: unknown }>(
            `SELECT sent_parts, message_ids, reserved_at, sent_at, failure_reason, created_at
             FROM vocal_ai_personal_reports`,
        );
        expect(rows[0]).toMatchObject({
            sent_parts: 0,
            message_ids: [],
            reserved_at: null,
            sent_at: null,
            failure_reason: null,
        });
        expect(rows[0].created_at).toBeInstanceOf(Date);
    });

    it('rejects an employee without a report with 23503', async () => {
        await expect(insertEmployee('2026-12-08', 'd1', 'a@x.ru')).rejects.toMatchObject({
            code: '23503',
        });
    });

    it('rejects a duplicate employee in a report with 23505', async () => {
        await insertReport('2026-12-08');
        await insertEmployee('2026-12-08', 'd1', 'a@x.ru');
        await expect(insertEmployee('2026-12-08', 'd1', 'a@x.ru')).rejects.toMatchObject({
            code: '23505',
        });
    });

    it.each(['llm', 'fallback', 'none'])('accepts phrasing %s', async (p) => {
        await insertReport('2026-12-08');
        await expect(insertEmployee('2026-12-08', 'd1', 'a@x.ru', p)).resolves.toBeDefined();
    });

    it('rejects an unknown phrasing with 23514', async () => {
        await insertReport('2026-12-08');
        await expect(insertEmployee('2026-12-08', 'd1', 'a@x.ru', 'gpt')).rejects.toMatchObject({
            code: '23514',
        });
    });

    it('defaults mistakes to an empty array and keeps nullable baseline', async () => {
        await insertReport('2026-12-08');
        await insertEmployee('2026-12-08', 'd1', 'a@x.ru');
        const { rows } = await client.query(
            `SELECT mistakes, baseline_date, delta_tenths FROM vocal_ai_personal_report_employees`,
        );
        expect(rows[0]).toEqual({ mistakes: [], baseline_date: null, delta_tenths: null });
    });

    it('cascades employee deletion with the report', async () => {
        await insertReport('2026-12-08');
        await insertEmployee('2026-12-08', 'd1', 'a@x.ru');
        await client.query('DELETE FROM vocal_ai_personal_reports');
        const { rows } = await client.query('SELECT 1 FROM vocal_ai_personal_report_employees');
        expect(rows).toHaveLength(0);
    });

    it('has the baseline index on (employee_key, report_month, report_date DESC)', async () => {
        const { rows } = await client.query<{ indexdef: string }>(
            `SELECT indexdef FROM pg_indexes WHERE tablename = 'vocal_ai_personal_report_employees'`,
        );
        expect(
            rows.some((r) => r.indexdef.includes('(employee_key, report_month, report_date DESC)')),
        ).toBe(true);
    });
});
