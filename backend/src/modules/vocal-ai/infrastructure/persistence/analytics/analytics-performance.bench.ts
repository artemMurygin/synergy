import { createVocalAiSettings } from '../../config/vocal-ai-settings.test-support';
/**
 * Замер производительности аналитических запросов VocalAI на синтетическом объёме.
 * Запуск вручную (не входит в `npm test`), из `backend/`:
 *   PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@127.0.0.1:5433/postgres \
 *   [BENCH_CALLS=200000] npx tsx src/modules/vocal-ai/infrastructure/persistence/analytics/analytics-performance.bench.ts
 * Создаёт временную БД, заливает данные, печатает объём, p95 и планы `EXPLAIN (ANALYZE, BUFFERS)`.
 */
import { randomUUID } from 'node:crypto';
import { Client, type QueryResultRow } from 'pg';
import { createPool, type Query, type QueryContext } from 'slonik';
import { migrate } from '../../../../../database/postgres/migrator';
import { AggregationSpec } from '../../../domain/analytics/aggregation-spec.value-object';
import { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import { EmployeeKey } from '../../../domain/analytics/employee-key.value-object';
import { OrgSnapshot } from '../../../domain/analytics/org-snapshot';
import { SearchSpec } from '../../../domain/analytics/search-spec.value-object';
import { METRIC_CANDIDATES_LIMIT } from './analytics-lookup.query';
import { SlonikCallAnalyticsRepository } from './slonik-call-analytics.repository';

const CALLS = Number(process.env.BENCH_CALLS ?? '200000');
const METRICS_PER_CALL = 16;
const TRANSCRIPT_LINES_PER_CALL = 10;
const EXTRA_METRICS = 400;
const EMPLOYEES = 200;
const DEPARTMENTS = 20;
const KEY_SET_SIZE = 500;
const RUNS = 20;
const TARGET_P95_MS = 2000;
const TIMEOUT_MS = 60_000;

interface CapturedStatement {
    text: string;
    values: unknown[];
}

const log = (line = ''): void => {
    process.stdout.write(`${line}\n`);
};

const percentile95 = (samples: number[]): number => {
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
};

class BenchDb {
    private constructor(
        private readonly adminUrl: string,
        private readonly dbName: string,
        private readonly client: Client,
    ) {}

    static async create(adminUrl: string): Promise<BenchDb> {
        const dbName = `vocal_ai_bench_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const url = new URL(adminUrl);
        url.pathname = `/${dbName}`;
        await migrate(url.toString());
        const client = new Client({ connectionString: url.toString() });
        await client.connect();
        return new BenchDb(adminUrl, dbName, client);
    }

    async exec(text: string, params: unknown[] = []): Promise<void> {
        await this.client.query(text, params);
    }

    async rows<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
        const result = await this.client.query<T>(text, params);
        return result.rows;
    }

    async destroy(): Promise<void> {
        await this.client.end();
        const admin = new Client({ connectionString: this.adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${this.dbName} WITH (FORCE)`);
        await admin.end();
    }
}

async function seed(db: BenchDb): Promise<void> {
    await db.exec(
        `INSERT INTO vocal_ai_projects (project_id, title, min_metric_score, max_metric_score,
                                        problem_call_mode, problem_call_threshold, problem_call_unit)
         VALUES ('p1', 'Проект Бенч', 0, 10, 'SCORE_BELOW', 50, 'PERCENT');
         INSERT INTO vocal_ai_metric_groups (group_id, project_id, name)
         SELECT g, 'p1', 'Группа ' || g FROM generate_series(1, 4) g;
         INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title, min_score, max_score)
         SELECT m, 'p1', (m + 3) / 4, 'Метрика ' || m, 0, 10 FROM generate_series(1, ${String(METRICS_PER_CALL)}) m;
         INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title, min_score, max_score)
         SELECT 1000 + m, 'p1', 1, 'Метрика справочная ' || m, 0, 10 FROM generate_series(1, ${String(EXTRA_METRICS)}) m;
         INSERT INTO vocal_ai_summary_types (summary_type_id, project_id, title) VALUES (1, 'p1', 'Итог');
         INSERT INTO vocal_ai_tags (tag_id, project_id, title) VALUES (1, 'p1', 'Тег');
         INSERT INTO vocal_ai_tag_values (tag_value_id, tag_id, value)
         SELECT v, 1, 'Значение ' || v FROM generate_series(1, 4) v`,
    );

    await db.exec(
        `INSERT INTO vocal_ai_calls
            (call_id, project_id, manager, manager_external_id, call_type, call_created_at,
             call_completed_at, scored_at, duration_seconds, total_score, max_score, detail_synced_at)
         SELECT g, 'p1', 'Сотрудник ' || (g % $2), 'emp' || (g % $2) || '@example.test',
                CASE WHEN g % 3 = 0 THEN 'outgoing' ELSE 'incoming' END,
                timestamptz '2026-01-01' + (g % 330) * interval '1 day' + (g % 86400) * interval '1 second',
                timestamptz '2026-01-01' + (g % 330) * interval '1 day' + (g % 86400 + 300) * interval '1 second',
                timestamptz '2026-01-01' + (g % 330) * interval '1 day' + (g % 86400 + 600) * interval '1 second',
                60 + g % 900, g % 101, 100, now()
         FROM generate_series(1, $1::int) g`,
        [CALLS, EMPLOYEES],
    );
    await db.exec(
        `INSERT INTO vocal_ai_call_metric_scores (call_id, metric_id, score_value, max_score, reason, recommendations)
         SELECT c, m, (c + m) % 11, 10,
                'Причина оценки ' || ((c * m) % 50) || CASE WHEN c % 100 = 0 THEN ' рассрочка' ELSE '' END,
                'Рекомендация ' || (m % 7)
         FROM generate_series(1, $1::int) c CROSS JOIN generate_series(1, $2::int) m`,
        [CALLS, METRICS_PER_CALL],
    );
    await db.exec(
        `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
         SELECT c, gr, (c + gr) % 41, 40
         FROM generate_series(1, $1::int) c CROSS JOIN generate_series(1, 4) gr`,
        [CALLS],
    );
    await db.exec(
        `INSERT INTO vocal_ai_call_tags (call_id, tag_value_id)
         SELECT g, 1 + g % 4 FROM generate_series(1, $1::int) g`,
        [CALLS],
    );
    await db.exec(
        `INSERT INTO vocal_ai_call_summaries (call_id, summary_type_id, summary_text)
         SELECT g, 1, 'Клиент обсуждал тариф ' || (g % 20) || ', доставку и оплату'
                      || CASE WHEN g % 100 = 0 THEN ', рассрочку на год' ELSE '' END
         FROM generate_series(1, $1::int) g`,
        [CALLS],
    );
    await db.exec(
        `INSERT INTO vocal_ai_call_transcript_lines
            (call_id, line_index, line_id, speaker_name, speaker_role,
             start_time_seconds, end_time_seconds, text)
         SELECT c, i, c::bigint * 100 + i, 'Спикер',
                CASE WHEN i % 2 = 0 THEN 'manager' ELSE 'client' END, i, i + 1,
                CASE WHEN c % 100 = 0 AND i = 5 THEN 'Можем оформить рассрочку на год'
                     ELSE 'Реплика про тариф ' || (c % 20) || ' и условия ' || (i % 5) END
         FROM generate_series(1, $1::int) c CROSS JOIN generate_series(0, $2::int - 1) i`,
        [CALLS, TRANSCRIPT_LINES_PER_CALL],
    );
    await db.exec('ANALYZE');
}

async function main(): Promise<void> {
    const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
    if (adminUrl === undefined) throw new Error('PROGRAMS_ETL_TEST_ADMIN_URL is required');
    const db = await BenchDb.create(adminUrl);
    const captured: CapturedStatement[] = [];
    try {
        const seedStart = Date.now();
        await seed(db);
        log(`# Замер аналитики VocalAI`);
        log(`Заливка данных: ${String(Math.round((Date.now() - seedStart) / 1000))} с`);
        const counts = await db.rows<{ table_name: string; rows: string }>(
            `SELECT 'calls' AS table_name, count(*)::text AS rows FROM vocal_ai_calls
             UNION ALL SELECT 'metric_scores', count(*)::text FROM vocal_ai_call_metric_scores
             UNION ALL SELECT 'summaries', count(*)::text FROM vocal_ai_call_summaries
             UNION ALL SELECT 'transcript_lines', count(*)::text FROM vocal_ai_call_transcript_lines`,
        );
        log('Объём данных:');
        for (const row of counts) log(`- ${row.table_name}: ${row.rows}`);

        const [{ name }] = await db.rows<{ name: string }>('SELECT current_database() AS name');
        const url = new URL(adminUrl);
        url.pathname = `/${name}`;
        const pool = await createPool(url.toString(), {
            interceptors: [
                {
                    name: 'capture-statements',
                    transformQuery: (_context: QueryContext, query: Query) => {
                        captured.push({ text: query.sql, values: [...query.values] });
                        return query;
                    },
                },
            ],
        });
        const repository = new SlonikCallAnalyticsRepository(
            pool,
            createVocalAiSettings({ analyticsStatementTimeoutMs: TIMEOUT_MS }),
        );

        const month = {
            from: new Date('2026-03-01T00:00:00+03:00'),
            to: new Date('2026-04-01T00:00:00+03:00'),
        };
        const quarter = {
            from: new Date('2026-03-01T00:00:00+03:00'),
            to: new Date('2026-06-01T00:00:00+03:00'),
        };
        const org = OrgSnapshot.create({
            departments: Array.from({ length: DEPARTMENTS }, (_, i) => ({
                id: `d${String(i)}`,
                name: `Отдел ${String(i)}`,
                headUserId: null,
                parentId: null,
            })),
            employees: Array.from({ length: EMPLOYEES }, (_, i) => ({
                userId: `u${String(i)}`,
                fullName: `Сотрудник ${String(i)}`,
                email: `emp${String(i)}@example.test`,
                departmentId: `d${String(i % DEPARTMENTS)}`,
                isActive: true,
            })),
        });
        const keySet = Array.from(
            { length: KEY_SET_SIZE },
            (_, i) => new EmployeeKey(`emp${String(i)}@example.test`),
        );
        const scenarios: { name: string; run: () => Promise<unknown> }[] = [
            {
                name: `lookup метрик: окно ${String(METRIC_CANDIDATES_LIMIT)} кандидатов с подсчётом оценок`,
                run: () =>
                    repository.findMetricCandidates(
                        'метрика',
                        undefined,
                        'all',
                        METRIC_CANDIDATES_LIMIT,
                    ),
            },
            {
                name: 'aggregate: metricIds из 4 id, сотрудник, квартал',
                run: () =>
                    repository.aggregate(
                        CallFilter.create({ period: quarter }),
                        AggregationSpec.create({
                            groupBy: ['employee'],
                            measures: ['calls', 'metric_avg_pct', 'metric_fail_share'],
                            metricIds: ['3', '5', '9', '12'],
                        }),
                        null,
                    ),
            },
            {
                name: 'aggregate: сотрудник x метрика, месяц',
                run: () =>
                    repository.aggregate(
                        CallFilter.create({
                            employeeKeys: [new EmployeeKey('emp7@example.test')],
                            period: month,
                        }),
                        AggregationSpec.create({
                            groupBy: ['employee'],
                            measures: ['calls', 'metric_avg_score'],
                            metricId: '3',
                        }),
                        null,
                    ),
            },
            {
                name: `aggregate: ${String(KEY_SET_SIZE)} ключей сотрудников, квартал`,
                run: () =>
                    repository.aggregate(
                        CallFilter.create({ employeeKeys: keySet, period: quarter }),
                        AggregationSpec.create({
                            groupBy: ['employee'],
                            measures: ['calls', 'avg_score_pct'],
                        }),
                        null,
                    ),
            },
            {
                name: `search: ${String(KEY_SET_SIZE)} исключённых ключей, квартал`,
                run: () =>
                    repository.search(
                        CallFilter.create({ excludedEmployeeKeys: keySet, period: quarter }),
                        SearchSpec.create({}),
                    ),
            },
            {
                name: 'aggregate: отдел, месяц',
                run: () =>
                    repository.aggregate(
                        CallFilter.create({ period: month }),
                        AggregationSpec.create({
                            groupBy: ['department'],
                            measures: ['calls', 'avg_score_pct'],
                        }),
                        org,
                    ),
            },
            {
                name: 'search: текст по саммари, квартал',
                run: () =>
                    repository.search(
                        CallFilter.create({
                            period: quarter,
                            text: { query: 'рассрочка', in: ['summaries'] },
                        }),
                        SearchSpec.create({}),
                    ),
            },
            {
                name: 'search: текст по транскрипции, квартал',
                run: () =>
                    repository.search(
                        CallFilter.create({
                            period: quarter,
                            text: { query: 'рассрочка', in: ['transcript'] },
                        }),
                        SearchSpec.create({}),
                    ),
            },
            {
                name: 'search: текст по транскрипции, без периода',
                run: () =>
                    repository.search(
                        CallFilter.create({ text: { query: 'рассрочка', in: ['transcript'] } }),
                        SearchSpec.create({}),
                    ),
            },
        ];

        log();
        log(`## p95 (${String(RUNS)} прогонов после прогрева, цель < ${String(TARGET_P95_MS)} мс)`);
        const plans: { name: string; statements: { text: string; plan: string }[] }[] = [];
        for (const scenario of scenarios) {
            await scenario.run();
            const samples: number[] = [];
            for (let run = 0; run < RUNS; run++) {
                const startedAt = performance.now();
                await scenario.run();
                samples.push(performance.now() - startedAt);
            }
            const p95 = percentile95(samples);
            log(
                `- ${scenario.name}: p95 ${p95.toFixed(0)} мс, макс ${Math.max(...samples).toFixed(0)} мс — ${p95 < TARGET_P95_MS ? 'цель достигнута' : 'ЦЕЛЬ НЕ ДОСТИГНУТА'}`,
            );
            captured.length = 0;
            await scenario.run();
            const statements = captured.filter(
                (s) => /^\s*(WITH|SELECT)/i.test(s.text) && !s.text.includes('set_config'),
            );
            const explained: { text: string; plan: string }[] = [];
            for (const statement of statements) {
                const rows = await db.rows<Record<string, string>>(
                    `EXPLAIN (ANALYZE, BUFFERS) ${statement.text}`,
                    statement.values,
                );
                explained.push({
                    text: statement.text,
                    plan: rows.map((r) => r['QUERY PLAN']).join('\n'),
                });
            }
            plans.push({ name: scenario.name, statements: explained });
        }

        log();
        log('## Планы EXPLAIN (ANALYZE, BUFFERS)');
        for (const entry of plans) {
            log();
            log(`### ${entry.name}`);
            entry.statements.forEach((statement, index) => {
                log(`Запрос ${String(index + 1)}:`);
                log(statement.plan);
            });
        }
        await pool.end();
    } finally {
        await db.destroy();
    }
}

main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
});
