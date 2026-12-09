import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../../database/postgres/transaction-runner';
import { QualityScoreQuery } from '../../../../infrastructure/persistence/quality-report/quality-score.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface CallSeed {
    project?: string;
    /** Балл группы «Основные критерии» (2462); null — у звонка нет итога основной группы. */
    total?: number | null;
    max?: number;
    /** Балл группы «Дополнительные критерии» (2463, штрафы); в расчёт не входит. */
    extra?: number;
    createdAt?: string | null;
    field3?: string | null;
}

const MAIN_GROUP = '2462';
const EXTRA_GROUP = '2463';

describe.skipIf(adminUrl === undefined)('QualityScoreQuery', () => {
    const dbName = `quality_score_q_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const from = new Date('2026-12-01T00:00:00+03:00');
    const to = new Date('2026-12-07T09:00:00+03:00');
    let client: Client;
    let pool: DatabasePool;
    let query: QualityScoreQuery;
    let nextId = 1;

    const seed = async (c: CallSeed): Promise<void> => {
        const project = c.project ?? '515';
        await client.query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ($1, $1) ON CONFLICT DO NOTHING`,
            [project],
        );
        const callId = nextId++;
        await client.query(
            `INSERT INTO vocal_ai_calls (call_id, project_id, total_score, max_score, call_created_at, field3)
             VALUES ($1, $2, 0, 100, $3, $4)`,
            [
                callId,
                project,
                c.createdAt === undefined ? '2026-12-03T12:00:00+03:00' : c.createdAt,
                c.field3 === undefined ? '10' : c.field3,
            ],
        );
        const total = c.total === undefined ? 8 : c.total;
        if (total !== null) {
            await client.query(
                `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
                 VALUES ($1, $2, $3, $4)`,
                [callId, MAIN_GROUP, total, c.max ?? 10],
            );
        }
        await client.query(
            `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
             VALUES ($1, $2, $3, 0)`,
            [callId, EXTRA_GROUP, c.extra ?? -5],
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
        pool = await createPool(dbUrl);
        await client.query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('515', '515'), ('999', '999')`,
        );
        await client.query(
            `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name)
             VALUES (2462, '515', 'Основные критерии'), (2463, '515', 'Дополнительные критерии')`,
        );
        query = new QualityScoreQuery(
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

    it('returns company null and no departments when there are no scored calls', async () => {
        expect(await query.scoresForPeriod('515', MAIN_GROUP, from, to)).toEqual({
            company: null,
            departments: [],
        });
    });

    it('считает только группу «Основные критерии»: штрафы дополнительной группы не учитываются', async () => {
        await seed({ total: 73, max: 100, extra: -16 });
        await seed({ total: 62, max: 100, extra: -6 });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company?.calls).toBe(2);
        expect(result.company?.percent).toBeCloseTo(67.5, 9);
    });

    it('averages call percentages unrounded, overall and per department', async () => {
        await seed({ total: 8, max: 10, field3: '10' }); // 80
        await seed({ total: 1, max: 3, field3: '10' }); // 33.333...
        await seed({ total: 9, max: 10, field3: '12' }); // 90

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company?.calls).toBe(3);
        expect(result.company?.percent).toBeCloseTo((80 + 100 / 3 + 90) / 3, 9);
        const byKey = Object.fromEntries(result.departments.map((d) => [d.fieldValue, d]));
        expect(byKey['10'].calls).toBe(2);
        expect(byKey['10'].percent).toBeCloseTo((80 + 100 / 3) / 2, 9);
        expect(byKey['12']).toMatchObject({ calls: 1, percent: 90 });
        expect(result.departments).toHaveLength(2);
    });

    it('ignores calls of another project', async () => {
        await seed({ project: '999', total: 1, max: 10 });
        await seed({ total: 8, max: 10 });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company).toEqual({ percent: 80, calls: 1 });
    });

    it('ignores calls without a main-group score or with zero main-group max', async () => {
        await seed({ total: null });
        await seed({ max: 0 });
        await seed({ total: 5, max: 10 });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company).toEqual({ percent: 50, calls: 1 });
    });

    it('treats the period as [from, to): includes from, excludes to and null dates', async () => {
        await seed({ total: 10, max: 10, createdAt: from.toISOString() });
        await seed({ total: 0, max: 10, createdAt: to.toISOString() });
        await seed({ total: 0, max: 10, createdAt: '2026-11-30T23:59:59+03:00' });
        await seed({ total: 0, max: 10, createdAt: null });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company).toEqual({ percent: 100, calls: 1 });
    });

    it('нормализует field3 так же, как JS trim: табуляция, перевод строки и NBSP не создают отдельных групп', async () => {
        await seed({ total: 8, max: 10, field3: '3 ЯР' });
        await seed({ total: 8, max: 10, field3: '3 ЯР\u00a0' });
        await seed({ total: 8, max: 10, field3: '\t3 ЯР\n' });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.departments).toEqual([{ fieldValue: '3 ЯР', percent: 80, calls: 3 }]);
    });

    it('trims field3 whitespace so padded values form one department', async () => {
        await seed({ total: 8, max: 10, field3: ' 10 ' });
        await seed({ total: 6, max: 10, field3: '10' });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.departments).toHaveLength(1);
        expect(result.departments[0]).toMatchObject({ fieldValue: '10', calls: 2 });
        expect(result.departments[0].percent).toBeCloseTo(70, 9);
    });

    it('counts calls with empty, blank or null field3 in the company only', async () => {
        await seed({ total: 10, max: 10, field3: '10' });
        await seed({ total: 0, max: 10, field3: '' });
        await seed({ total: 0, max: 10, field3: '   ' });
        await seed({ total: 0, max: 10, field3: null });

        const result = await query.scoresForPeriod('515', MAIN_GROUP, from, to);

        expect(result.company).toEqual({ percent: 25, calls: 4 });
        expect(result.departments).toEqual([{ fieldValue: '10', percent: 100, calls: 1 }]);
    });
});
