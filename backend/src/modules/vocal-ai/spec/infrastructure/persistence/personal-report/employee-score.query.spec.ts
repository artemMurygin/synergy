import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../../database/postgres/transaction-runner';
import type { EmployeeScoreRow } from '../../../../domain/ports/employee-score-query.port';
import { EmployeeScoreQuery } from '../../../../infrastructure/persistence/personal-report/employee-score.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface CallSeed {
    project?: string;
    manager?: string | null;
    /** Балл основной группы; null — у звонка нет итога группы. */
    total?: number | null;
    max?: number;
    createdAt?: string;
}

const GROUP = '2462';

describe.skipIf(adminUrl === undefined)('EmployeeScoreQuery', () => {
    const dbName = `emp_score_q_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const period = {
        from: new Date('2026-12-01T00:00:00+03:00'),
        to: new Date('2026-12-08T09:00:00+03:00'),
    };
    const day = {
        from: new Date('2026-12-07T00:00:00+03:00'),
        to: new Date('2026-12-08T00:00:00+03:00'),
    };
    let client: Client;
    let pool: DatabasePool;
    let query: EmployeeScoreQuery;
    let nextId = 1;

    const seed = async (c: CallSeed): Promise<void> => {
        const callId = nextId++;
        await client.query(
            `INSERT INTO vocal_ai_calls
                (call_id, project_id, total_score, max_score, call_created_at, manager_external_id)
             VALUES ($1, $2, 0, 100, $3, $4)`,
            [
                callId,
                c.project ?? '515',
                c.createdAt ?? '2026-12-03T12:00:00+03:00',
                c.manager === undefined ? 'ivan@x.ru' : c.manager,
            ],
        );
        const total = c.total === undefined ? 8 : c.total;
        if (total !== null) {
            await client.query(
                `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
                 VALUES ($1, $2, $3, $4)`,
                [callId, GROUP, total, c.max ?? 10],
            );
        }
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
        await client.query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('515', '515'), ('999', '999')`,
        );
        await client.query(
            `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name)
             VALUES (2462, '515', 'Основные критерии'), (2463, '515', 'Дополнительные')`,
        );
        query = new EmployeeScoreQuery(
            new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } })),
        );
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM vocal_ai_calls');
        nextId = 1;
    });

    const run = (emails: string[]): Promise<EmployeeScoreRow[]> =>
        query.scoresForPeriod('515', GROUP, emails, period, day);

    it('returns nothing when there are no calls', async () => {
        expect(await run(['ivan@x.ru'])).toEqual([]);
    });

    it('averages call percentages unrounded and counts period and day calls', async () => {
        await seed({ total: 8, max: 10, createdAt: '2026-12-07T10:00:00+03:00' }); // 80, вчера
        await seed({ total: 1, max: 3, createdAt: '2026-12-02T10:00:00+03:00' }); // 33.33..

        const rows = await run(['ivan@x.ru']);

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ employeeKey: 'ivan@x.ru', callsPeriod: 2, callsDay: 1 });
        expect(rows[0].percent).toBeCloseTo((80 + 100 / 3) / 2, 9);
    });

    it('ignores calls of another project', async () => {
        await seed({ project: '999', total: 1, max: 10 });
        await seed({ total: 9, max: 10 });

        const rows = await run(['ivan@x.ru']);

        expect(rows[0]).toMatchObject({ callsPeriod: 1, percent: 90 });
    });

    it('ignores unscored calls: no group total or zero maximum', async () => {
        await seed({ total: null });
        await seed({ total: 0, max: 0 });
        await seed({ total: 5, max: 10 });

        const rows = await run(['ivan@x.ru']);

        expect(rows).toEqual([
            { employeeKey: 'ivan@x.ru', percent: 50, callsPeriod: 1, callsDay: 0 },
        ]);
    });

    it('matches emails ignoring case and surrounding spaces in manager_external_id', async () => {
        await seed({ manager: '  Ivan@X.ru ', total: 6, max: 10 });

        const rows = await run(['ivan@x.ru']);

        expect(rows).toEqual([
            { employeeKey: 'ivan@x.ru', percent: 60, callsPeriod: 1, callsDay: 0 },
        ]);
    });

    it('does not return employees outside the list or calls without manager', async () => {
        await seed({ manager: 'other@x.ru' });
        await seed({ manager: null });

        expect(await run(['ivan@x.ru'])).toEqual([]);
    });

    it('returns an employee per email', async () => {
        await seed({ manager: 'ivan@x.ru', total: 8 });
        await seed({ manager: 'petr@x.ru', total: 6 });

        const rows = await run(['ivan@x.ru', 'petr@x.ru']);

        expect(rows.map((r) => r.employeeKey).sort()).toEqual(['ivan@x.ru', 'petr@x.ru']);
    });

    it('respects the period and day boundaries: from inclusive, to exclusive', async () => {
        await seed({ createdAt: '2026-12-07T00:00:00+03:00' }); // начало вчера: вчера
        await seed({ createdAt: '2026-12-06T23:59:59+03:00' }); // позавчера: период, не вчера
        await seed({ createdAt: '2026-12-08T00:00:00+03:00' }); // сегодня: период, не вчера
        await seed({ createdAt: '2026-12-08T09:00:00+03:00' }); // period.to: исключён
        await seed({ createdAt: '2026-11-30T23:59:59+03:00' }); // до периода

        const rows = await run(['ivan@x.ru']);

        expect(rows[0]).toMatchObject({ callsPeriod: 3, callsDay: 1 });
    });

    it('returns nothing for an empty email list', async () => {
        await seed({});
        expect(await run([])).toEqual([]);
    });
});
