import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe } from 'vitest';
import { migrate } from '../../../../../database/postgres/migrator';

/**
 * Тестовая инфраструктура DB-тестов аналитики VocalAI: временная база, применённые
 * миграции, slonik-пул и билдеры синтетических данных (без реальных ФИО, телефонов и email).
 * Без PROGRAMS_ETL_TEST_ADMIN_URL тесты пропускаются (`describeWithAnalyticsDb`).
 */
export const analyticsAdminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

export interface ProjectSeed {
    projectId: string;
    title?: string;
    minMetricScore?: number | null;
    maxMetricScore?: number | null;
    /** Правило проблемного звонка; по умолчанию SCORE_BELOW / PERCENT / 50. */
    problemCallMode?: string | null;
    problemCallThreshold?: number | null;
    problemCallUnit?: string | null;
    spaceId?: number | null;
}

export interface MetricSeed {
    metricId: number;
    projectId: string;
    title?: string;
    groupId?: number | null;
    minScore?: number | null;
    maxScore?: number | null;
}

export interface MetricGroupSeed {
    groupId: number;
    projectId: string;
    name?: string;
}

export interface TagSeed {
    tagId: number;
    projectId: string;
    title?: string;
    values: { tagValueId: number; value: string }[];
}

export interface SummaryTypeSeed {
    summaryTypeId: number;
    projectId: string;
    title?: string;
}

export interface CallSeed {
    callId: number;
    projectId: string;
    manager?: string | null;
    /** Контактное поле клиента (vocal_ai_calls.client); аналитика его не выбирает. */
    client?: string | null;
    managerExternalId?: string | null;
    callType?: string | null;
    callCreatedAt?: Date | null;
    callCompletedAt?: Date | null;
    scoredAt?: Date | null;
    durationSeconds?: number | null;
    totalScore?: number | null;
    maxScore?: number | null;
    field1?: string | null;
    field2?: string | null;
    fieldAi?: string | null;
    /** По умолчанию true (деталь выгружена); false - транскрипция «не загружена». */
    detailSynced?: boolean;
    spaceId?: number | null;
}

export interface MetricScoreSeed {
    callId: number;
    metricId: number;
    scoreValue: number;
    maxScore: number;
    reason?: string | null;
    recommendations?: string | null;
    isException?: boolean;
    citations?: number[];
}

export interface GroupScoreSeed {
    callId: number;
    groupId: number;
    scoreSum: number;
    scoreSumMax: number;
}

export interface SummarySeed {
    callId: number;
    summaryTypeId: number;
    summaryText: string;
}

export interface TranscriptLineSeed {
    callId: number;
    lineIndex: number;
    text: string;
    speakerRole?: 'manager' | 'client';
    speakerName?: string;
    lineId?: number;
}

export class AnalyticsTestDb {
    private constructor(
        private readonly adminUrl: string,
        private readonly dbName: string,
        private readonly client: Client,
        readonly pool: DatabasePool,
    ) {}

    static async create(adminUrl: string): Promise<AnalyticsTestDb> {
        const dbName = `vocal_ai_analytics_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl, dbName);
        await migrate(dbUrl);
        const client = new Client({ connectionString: dbUrl });
        await client.connect();
        const pool = await createPool(dbUrl);
        return new AnalyticsTestDb(adminUrl, dbName, client, pool);
    }

    async destroy(): Promise<void> {
        await this.pool.end();
        await this.client.end();
        const admin = new Client({ connectionString: this.adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${this.dbName} WITH (FORCE)`);
        await admin.end();
    }

    /** Очищает данные между тестами (справочники и звонки). */
    async reset(): Promise<void> {
        await this.exec(
            `DELETE FROM vocal_ai_calls;
             DELETE FROM vocal_ai_metric_grades;
             DELETE FROM vocal_ai_metrics;
             DELETE FROM vocal_ai_metric_groups;
             DELETE FROM vocal_ai_tag_values;
             DELETE FROM vocal_ai_tags;
             DELETE FROM vocal_ai_summary_types;
             DELETE FROM vocal_ai_projects;
             DELETE FROM vocal_ai_spaces;
             DELETE FROM vocal_ai_campaigns`,
        );
    }

    async exec(text: string, params: unknown[] = []): Promise<void> {
        await this.client.query(text, params);
    }

    async rows<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
        return (await this.client.query(text, params)).rows as T[];
    }

    async project(seed: ProjectSeed): Promise<void> {
        const hasMode = seed.problemCallMode !== undefined;
        await this.exec(
            `INSERT INTO vocal_ai_projects
                (project_id, title, min_metric_score, max_metric_score,
                 problem_call_mode, problem_call_threshold, problem_call_unit, space_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
                seed.projectId,
                seed.title ?? `Проект ${seed.projectId}`,
                seed.minMetricScore ?? 0,
                seed.maxMetricScore ?? 10,
                hasMode ? seed.problemCallMode : 'SCORE_BELOW',
                hasMode ? (seed.problemCallThreshold ?? null) : (seed.problemCallThreshold ?? 50),
                hasMode ? (seed.problemCallUnit ?? null) : (seed.problemCallUnit ?? 'PERCENT'),
                seed.spaceId ?? null,
            ],
        );
    }

    /** Пространство (вместе с кампанией-заглушкой); идемпотентно. */
    async space(spaceId: number): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_campaigns (campaign_id, title) VALUES (1, 'Кампания')
             ON CONFLICT DO NOTHING;
             INSERT INTO vocal_ai_spaces (space_id, campaign_id, title)
             VALUES (${String(Math.trunc(spaceId))}, 1, 'Пространство')
             ON CONFLICT DO NOTHING`,
        );
    }

    async metricGroup(seed: MetricGroupSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name) VALUES ($1, $2, $3)`,
            [seed.groupId, seed.projectId, seed.name ?? `Группа ${String(seed.groupId)}`],
        );
    }

    async metric(seed: MetricSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title, min_score, max_score)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                seed.metricId,
                seed.projectId,
                seed.groupId ?? null,
                seed.title ?? `Метрика ${String(seed.metricId)}`,
                seed.minScore ?? 0,
                seed.maxScore ?? 10,
            ],
        );
    }

    async tag(seed: TagSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_tags (tag_id, project_id, title) VALUES ($1, $2, $3)`,
            [seed.tagId, seed.projectId, seed.title ?? `Тег ${String(seed.tagId)}`],
        );
        for (const value of seed.values) {
            await this.exec(
                `INSERT INTO vocal_ai_tag_values (tag_value_id, tag_id, value) VALUES ($1, $2, $3)`,
                [value.tagValueId, seed.tagId, value.value],
            );
        }
    }

    async summaryType(seed: SummaryTypeSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_summary_types (summary_type_id, project_id, title)
             VALUES ($1, $2, $3)`,
            [
                seed.summaryTypeId,
                seed.projectId,
                seed.title ?? `Саммари ${String(seed.summaryTypeId)}`,
            ],
        );
    }

    async call(seed: CallSeed): Promise<void> {
        const created = seed.callCreatedAt ?? new Date('2026-03-10T09:00:00Z');
        await this.exec(
            `INSERT INTO vocal_ai_calls
                (call_id, project_id, manager, client, manager_external_id, call_type,
                 call_created_at, call_completed_at, scored_at, duration_seconds,
                 total_score, max_score, field1, field2, field_ai, detail_synced_at, space_id)
             VALUES ($1, $2, $3, $17, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
            [
                seed.callId,
                seed.projectId,
                seed.manager === undefined ? 'Тестов Тест Тестович' : seed.manager,
                seed.managerExternalId === undefined
                    ? 'tester@example.test'
                    : seed.managerExternalId,
                seed.callType === undefined ? 'incoming' : seed.callType,
                created,
                seed.callCompletedAt ?? new Date(created.getTime() + 300_000),
                seed.scoredAt ?? null,
                seed.durationSeconds ?? 300,
                seed.totalScore ?? null,
                seed.maxScore ?? null,
                seed.field1 ?? null,
                seed.field2 ?? null,
                seed.fieldAi ?? null,
                seed.detailSynced === false ? null : new Date(),
                seed.spaceId ?? null,
                seed.client ?? null,
            ],
        );
    }

    async callTag(callId: number, tagValueId: number): Promise<void> {
        await this.exec(`INSERT INTO vocal_ai_call_tags (call_id, tag_value_id) VALUES ($1, $2)`, [
            callId,
            tagValueId,
        ]);
    }

    async metricScore(seed: MetricScoreSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_call_metric_scores
                (call_id, metric_id, score_value, max_score, reason, recommendations,
                 is_exception, citations)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::bigint[])`,
            [
                seed.callId,
                seed.metricId,
                seed.scoreValue,
                seed.maxScore,
                seed.reason ?? null,
                seed.recommendations ?? null,
                seed.isException ?? false,
                seed.citations ?? [],
            ],
        );
    }

    async groupScore(seed: GroupScoreSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
             VALUES ($1, $2, $3, $4)`,
            [seed.callId, seed.groupId, seed.scoreSum, seed.scoreSumMax],
        );
    }

    async summary(seed: SummarySeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_call_summaries (call_id, summary_type_id, summary_text)
             VALUES ($1, $2, $3)`,
            [seed.callId, seed.summaryTypeId, seed.summaryText],
        );
    }

    async transcriptLine(seed: TranscriptLineSeed): Promise<void> {
        await this.exec(
            `INSERT INTO vocal_ai_call_transcript_lines
                (call_id, line_index, line_id, speaker_name, speaker_role,
                 start_time_seconds, end_time_seconds, text)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
                seed.callId,
                seed.lineIndex,
                seed.lineId ?? seed.callId * 1000 + seed.lineIndex,
                seed.speakerName ?? 'Спикер',
                seed.speakerRole ?? (seed.lineIndex % 2 === 0 ? 'manager' : 'client'),
                seed.lineIndex,
                seed.lineIndex + 1,
                seed.text,
            ],
        );
    }
}

/**
 * `describe` с временной базой аналитики: создаёт её в beforeAll, удаляет в afterAll,
 * пропускается без PROGRAMS_ETL_TEST_ADMIN_URL.
 */
export function describeWithAnalyticsDb(
    name: string,
    body: (db: () => AnalyticsTestDb) => void,
): void {
    describe.skipIf(analyticsAdminUrl === undefined)(name, () => {
        let db: AnalyticsTestDb | undefined;
        beforeAll(async () => {
            db = await AnalyticsTestDb.create(analyticsAdminUrl ?? '');
        }, 60_000);
        afterAll(async () => {
            await db?.destroy();
        });
        body(() => {
            if (db === undefined) {
                throw new Error('AnalyticsTestDb is not initialised');
            }
            return db;
        });
    });
}
