import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../../database/postgres/transaction-runner';
import type { EmployeeMistakeRow } from '../../../../domain/ports/employee-mistakes-query.port';
import { EmployeeMistakesQuery } from '../../../../infrastructure/persistence/personal-report/employee-mistakes.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface MetricScore {
    metric: number;
    value: number;
    max?: number;
    group?: number;
    reason?: string | null;
    exception?: boolean;
}

interface CallSeed {
    project?: string;
    manager?: string;
    createdAt?: string;
    /** Итог основной группы: score_sum_max; 0 — звонок не оценён. */
    groupMax?: number;
    scores: MetricScore[];
}

const MAIN = 2462;
const PENALTY = 2463;
const MAIN_ID = String(MAIN);
const PENALTY_ID = String(PENALTY);

describe.skipIf(adminUrl === undefined)('EmployeeMistakesQuery', () => {
    const dbName = `emp_mist_q_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const day = {
        from: new Date('2026-12-07T00:00:00+03:00'),
        to: new Date('2026-12-08T00:00:00+03:00'),
    };
    let client: Client;
    let pool: DatabasePool;
    let query: EmployeeMistakesQuery;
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
                c.createdAt ?? '2026-12-07T12:00:00+03:00',
                c.manager ?? 'ivan@x.ru',
            ],
        );
        await client.query(
            `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
             VALUES ($1, $2, 1, $3)`,
            [callId, MAIN, c.groupMax ?? 10],
        );
        for (const s of c.scores) {
            await client.query(
                `INSERT INTO vocal_ai_call_metric_scores
                    (call_id, metric_id, metric_group_id, score_value, max_score, reason, is_exception)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [
                    callId,
                    s.metric,
                    s.group ?? MAIN,
                    s.value,
                    s.max ?? 5,
                    s.reason === undefined ? 'пояснение' : s.reason,
                    s.exception ?? false,
                ],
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
             VALUES (${MAIN_ID}, '515', 'Основные'), (${PENALTY_ID}, '515', 'Штрафы')`,
        );
        await client.query(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title)
             VALUES (1, '515', ${MAIN_ID}, 'Приветствие'), (2, '515', ${MAIN_ID}, 'Потребности'),
                    (3, '515', ${PENALTY_ID}, 'Грубость')`,
        );
        query = new EmployeeMistakesQuery(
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

    const run = (maxReasons = 5, maxChars = 400): Promise<EmployeeMistakeRow[]> =>
        query.mistakesForDay('515', String(MAIN), ['ivan@x.ru'], day, maxReasons, maxChars);

    it('counts failed calls per criterion with title from vocal_ai_metrics', async () => {
        await seed({
            scores: [
                { metric: 1, value: 2 },
                { metric: 2, value: 5 },
            ],
        });
        await seed({ scores: [{ metric: 1, value: 0 }] });

        const rows = await run();

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            employeeKey: 'ivan@x.ru',
            metricId: '1',
            title: 'Приветствие',
            count: 2,
        });
    });

    it('does not treat a criterion with the maximum score as a mistake', async () => {
        await seed({ scores: [{ metric: 1, value: 5, max: 5 }] });
        expect(await run()).toEqual([]);
    });

    it('excludes exceptions and the penalty group', async () => {
        await seed({
            scores: [
                { metric: 1, value: 0, exception: true },
                { metric: 3, value: 0, group: PENALTY },
            ],
        });
        expect(await run()).toEqual([]);
    });

    it('ignores unscored calls, other days, other projects and other employees', async () => {
        await seed({ groupMax: 0, scores: [{ metric: 1, value: 0 }] });
        await seed({ createdAt: '2026-12-06T23:59:59+03:00', scores: [{ metric: 1, value: 0 }] });
        await seed({ createdAt: '2026-12-08T00:00:00+03:00', scores: [{ metric: 1, value: 0 }] });
        await seed({ manager: 'other@x.ru', scores: [{ metric: 1, value: 0 }] });
        await seed({ project: '999', scores: [{ metric: 1, value: 0 }] });
        expect(await run()).toEqual([]);
    });

    it('matches manager email ignoring case and spaces', async () => {
        await seed({ manager: ' IVAN@x.ru ', scores: [{ metric: 2, value: 1 }] });
        expect(await run()).toMatchObject([{ metricId: '2', count: 1 }]);
    });

    it('takes up to maxReasons non-empty reasons, newest calls first, truncated', async () => {
        await seed({
            createdAt: '2026-12-07T09:00:00+03:00',
            scores: [{ metric: 1, value: 0, reason: 'старое' }],
        });
        await seed({
            createdAt: '2026-12-07T10:00:00+03:00',
            scores: [{ metric: 1, value: 0, reason: '   ' }],
        });
        await seed({
            createdAt: '2026-12-07T11:00:00+03:00',
            scores: [{ metric: 1, value: 0, reason: 'среднее' }],
        });
        await seed({
            createdAt: '2026-12-07T12:00:00+03:00',
            scores: [{ metric: 1, value: 0, reason: 'очень длинное пояснение' }],
        });
        await seed({
            createdAt: '2026-12-07T13:00:00+03:00',
            scores: [{ metric: 1, value: 0, reason: null }],
        });

        const rows = await run(2, 5);

        expect(rows[0].count).toBe(5);
        expect(rows[0].reasons).toEqual(['очень', 'средн']);
    });

    it('returns empty reasons when every reason is empty', async () => {
        await seed({ scores: [{ metric: 1, value: 0, reason: null }] });
        expect((await run())[0].reasons).toEqual([]);
    });

    it('returns nothing for an empty email list', async () => {
        await seed({ scores: [{ metric: 1, value: 0 }] });
        expect(await query.mistakesForDay('515', String(MAIN), [], day, 5, 400)).toEqual([]);
    });
});
