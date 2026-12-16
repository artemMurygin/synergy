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

type Row = Record<string, unknown>;

describe.skipIf(adminUrl === undefined)('042_vocal_ai_full_call_sync migration', () => {
    const dbName = `vocal_ai_full_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const query = async (sql: string, params: unknown[] = []): Promise<Row[]> =>
        (await client.query<Row>(sql, params)).rows;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);

        // Данные формата 040: проект с курсором, звонки (один - с проектом, которого нет
        // в vocal_ai_projects) и дочерние строки.
        await migrateBefore(dbUrl, '042');
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        await query(
            `INSERT INTO vocal_ai_projects (project_id, title, last_synced_at)
             VALUES ('p-known', 'Известный', now())`,
        );
        await query(
            `INSERT INTO vocal_ai_calls (call_id, project_id, total_score, max_score)
             VALUES (1, 'p-known', 7, 10), (2, 'p-orphan', 3, 10)`,
        );
        await query(
            `INSERT INTO vocal_ai_call_metric_scores
                (call_id, metric_id, metric_title, score_value, max_score)
             VALUES (1, 'm1', 'Метрика', 5, 10)`,
        );
        await query(
            `INSERT INTO vocal_ai_call_tags (call_id, tag_id, tag_title, value)
             VALUES (1, 't1', 'Тег', 'v1')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_summaries (call_id, summary_title, summary_text)
             VALUES (1, 'Итог', 'текст')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_transcript_lines
                (call_id, line_index, speaker_name, speaker_role, start_time_seconds,
                 end_time_seconds, text)
             VALUES (1, 0, 'Иван', 'manager', 0, 1, 'текст')`,
        );

        await migrate(dbUrl);
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    const seedReference = async (projectId: string): Promise<void> => {
        await query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ($1, $1)
             ON CONFLICT (project_id) DO NOTHING`,
            [projectId],
        );
    };

    it('creates all vocal_ai tables', async () => {
        const rows = await query(
            `SELECT table_name FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name LIKE 'vocal\\_ai\\_%'`,
        );
        expect(rows.map((r) => r.table_name).sort()).toEqual([
            'vocal_ai_call_group_scores',
            'vocal_ai_call_metric_scores',
            'vocal_ai_call_summaries',
            'vocal_ai_call_tags',
            'vocal_ai_call_transcript_lines',
            'vocal_ai_calls',
            'vocal_ai_campaigns',
            'vocal_ai_metric_grades',
            'vocal_ai_metric_groups',
            'vocal_ai_metrics',
            'vocal_ai_personal_report_employees',
            'vocal_ai_personal_reports',
            'vocal_ai_projects',
            'vocal_ai_quality_report_departments',
            'vocal_ai_quality_reports',
            'vocal_ai_spaces',
            'vocal_ai_summary_types',
            'vocal_ai_tag_values',
            'vocal_ai_tags',
        ]);
    });

    it('defines the expected primary keys of call child tables', async () => {
        const rows = await query(
            `SELECT tc.table_name, array_agg(kcu.column_name::text ORDER BY kcu.ordinal_position) AS cols
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'PRIMARY KEY'
               AND tc.table_name IN ('vocal_ai_call_metric_scores', 'vocal_ai_call_tags',
                                     'vocal_ai_call_summaries', 'vocal_ai_call_group_scores')
             GROUP BY tc.table_name`,
        );
        const pk = Object.fromEntries(rows.map((r) => [String(r.table_name), r.cols]));
        expect(pk).toEqual({
            vocal_ai_call_metric_scores: ['call_id', 'metric_id'],
            vocal_ai_call_tags: ['call_id', 'tag_value_id'],
            vocal_ai_call_summaries: ['call_id', 'summary_type_id'],
            vocal_ai_call_group_scores: ['call_id', 'group_id'],
        });
    });

    it('stores citations as BIGINT[] and adds line_id to transcript lines', async () => {
        const rows = await query(
            `SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns
             WHERE table_schema = 'public'
               AND ((table_name = 'vocal_ai_call_metric_scores' AND column_name = 'citations')
                 OR (table_name = 'vocal_ai_call_transcript_lines' AND column_name = 'line_id'))`,
        );
        const byName: Record<string, Row | undefined> = Object.fromEntries(
            rows.map((r) => [String(r.column_name), r]),
        );
        expect(byName.citations?.udt_name).toBe('_int8');
        expect(byName.line_id?.udt_name).toBe('int8');
        expect(byName.line_id?.is_nullable).toBe('NO');
    });

    it('has the partial index for calls without detail', async () => {
        const rows = await query(
            `SELECT indexdef FROM pg_indexes
             WHERE tablename = 'vocal_ai_calls' AND indexdef ILIKE '%detail_synced_at IS NULL%'`,
        );
        expect(rows).toHaveLength(1);
        expect(String(rows[0].indexdef)).toContain('(project_id)');
    });

    it('stores two values of the same tag for one call', async () => {
        await seedReference('p-tags');
        await query(
            `INSERT INTO vocal_ai_tags (tag_id, project_id, title) VALUES (10, 'p-tags', 'Тег')`,
        );
        await query(
            `INSERT INTO vocal_ai_tag_values (tag_value_id, tag_id, value)
             VALUES (101, 10, 'a'), (102, 10, 'b')`,
        );
        await query(`INSERT INTO vocal_ai_calls (call_id, project_id) VALUES (50, 'p-tags')`);
        await query(
            `INSERT INTO vocal_ai_call_tags (call_id, tag_value_id) VALUES (50, 101), (50, 102)`,
        );
        const rows = await query(`SELECT 1 FROM vocal_ai_call_tags WHERE call_id = 50`);
        expect(rows).toHaveLength(2);
        await expect(
            query(`INSERT INTO vocal_ai_call_tags (call_id, tag_value_id) VALUES (50, 101)`),
        ).rejects.toThrow();
    });

    it('rejects a call tag with an unknown tag value (FK)', async () => {
        await expect(
            query(`INSERT INTO vocal_ai_call_tags (call_id, tag_value_id) VALUES (50, 99999)`),
        ).rejects.toThrow();
    });

    it('stores metric scores with citations and rejects duplicates', async () => {
        await query(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (20, 'p-tags', 'М')`,
        );
        await query(
            `INSERT INTO vocal_ai_call_metric_scores
                (call_id, metric_id, score_value, max_score, citations)
             VALUES (50, 20, 5, 10, ARRAY[1, 2]::bigint[])`,
        );
        const [row] = await query(
            `SELECT citations FROM vocal_ai_call_metric_scores WHERE call_id = 50`,
        );
        expect(row.citations).toEqual(['1', '2']);
        await expect(
            query(
                `INSERT INTO vocal_ai_call_metric_scores (call_id, metric_id, score_value, max_score)
                 VALUES (50, 20, 6, 10)`,
            ),
        ).rejects.toThrow();
    });

    it('rejects a duplicate line_id in transcript lines', async () => {
        const insert = (idx: number, lineId: number): Promise<Row[]> =>
            query(
                `INSERT INTO vocal_ai_call_transcript_lines
                    (call_id, line_index, line_id, speaker_name, speaker_role,
                     start_time_seconds, end_time_seconds, text)
                 VALUES (50, $1, $2, 'Иван', 'client', 0, 1, 'текст')`,
                [idx, lineId],
            );
        await insert(0, 7001);
        await expect(insert(1, 7001)).rejects.toThrow();
    });

    it('enforces the foreign key from calls to projects', async () => {
        await expect(
            query(
                `INSERT INTO vocal_ai_calls (call_id, project_id) VALUES (60, 'no-such-project')`,
            ),
        ).rejects.toThrow();
    });

    it('resets sync cursors of all projects', async () => {
        const rows = await query(
            `SELECT last_synced_at, reference_synced_at FROM vocal_ai_projects`,
        );
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
            expect(row.last_synced_at).toBeNull();
            expect(row.reference_synced_at).toBeNull();
        }
    });

    describe('over data in the 040 format', () => {
        it('keeps existing calls', async () => {
            const rows = await query(
                `SELECT call_id, project_id, total_score FROM vocal_ai_calls
                 WHERE call_id IN (1, 2) ORDER BY call_id`,
            );
            expect(rows).toEqual([
                { call_id: '1', project_id: 'p-known', total_score: 7 },
                { call_id: '2', project_id: 'p-orphan', total_score: 3 },
            ]);
        });

        it('adds projects missing from vocal_ai_projects', async () => {
            const rows = await query(
                `SELECT project_id FROM vocal_ai_projects WHERE project_id IN ('p-known', 'p-orphan')
                 ORDER BY project_id`,
            );
            expect(rows.map((r) => r.project_id)).toEqual(['p-known', 'p-orphan']);
        });

        it('leaves new call columns NULL for old calls', async () => {
            const [row] = await query(
                `SELECT detail_synced_at, detail_version, manager_external_id, is_transcription
                 FROM vocal_ai_calls WHERE call_id = 1`,
            );
            expect(row).toEqual({
                detail_synced_at: null,
                detail_version: null,
                manager_external_id: null,
                is_transcription: null,
            });
        });

        it('drops old child rows', async () => {
            expect(
                await query(`SELECT 1 FROM vocal_ai_call_metric_scores WHERE call_id = 1`),
            ).toHaveLength(0);
            expect(await query(`SELECT 1 FROM vocal_ai_call_tags WHERE call_id = 1`)).toHaveLength(
                0,
            );
            expect(
                await query(`SELECT 1 FROM vocal_ai_call_summaries WHERE call_id = 1`),
            ).toHaveLength(0);
            expect(
                await query(`SELECT 1 FROM vocal_ai_call_transcript_lines WHERE call_id = 1`),
            ).toHaveLength(0);
        });
    });
});
