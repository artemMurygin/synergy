import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { MetricGroup } from '../../domain/entities/reference/metric-group.entity';
import { Metric } from '../../domain/entities/reference/metric.entity';
import { ProjectReferenceSnapshot } from '../../domain/entities/reference/project-reference-snapshot';
import { ReferenceCampaign } from '../../domain/entities/reference/reference-campaign.entity';
import { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import { SummaryType } from '../../domain/entities/reference/summary-type.entity';
import { TagValue } from '../../domain/entities/reference/tag-value.entity';
import { Tag } from '../../domain/entities/reference/tag.entity';
import { MetricGrade } from '../../domain/value-objects/metric-grade.value-object';
import { ProjectSettings } from '../../domain/value-objects/project-settings.value-object';
import { ReferenceRepository } from './slonik-reference.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

function settings(maxMetricScore = 10): ProjectSettings {
    return new ProjectSettings({
        isChecklistActive: true,
        connectionId: 7,
        connectionTitle: 'Подключение',
        fieldTitles: {
            field1: 'Поле 1',
            field2: null,
            field3: null,
            field4: null,
            field5: null,
            field6: null,
            fieldAi: null,
        },
        minMetricScore: 0,
        maxMetricScore,
        problemCall: { mode: 'percent', threshold: 50, unit: '%' },
    });
}

function campaign(id: number, title = `Кампания ${String(id)}`): ReferenceCampaign {
    return ReferenceCampaign.create({ campaignId: id, title });
}

function space(
    id: number,
    campaignId: number,
    title = `Пространство ${String(id)}`,
): ReferenceSpace {
    return ReferenceSpace.create({
        spaceId: id,
        campaignId,
        title,
        description: null,
        createdAt: null,
        isActive: true,
    });
}

function project(id: string, spaceId: number | null, title = `Проект ${id}`): ReferenceProject {
    return ReferenceProject.create({
        projectId: id,
        spaceId,
        title,
        description: null,
        totalCalls: 3,
        settings: settings(),
        isActive: true,
    });
}

function metric(id: string, projectId: string, groupId: string | null, grades: number[]): Metric {
    return Metric.create({
        metricId: id,
        projectId,
        groupId,
        title: `Метрика ${id}`,
        description: null,
        examples: null,
        recommendationsPrompt: null,
        exceptions: null,
        color: null,
        minScore: 0,
        maxScore: 5,
        isSumScore: false,
        isRecommendationsActive: false,
        isActive: true,
        createdAt: null,
        grades: grades.map((value) => new MetricGrade({ value, description: `g${String(value)}` })),
    });
}

function tag(id: string, projectId: string, valueIds: string[]): Tag {
    return Tag.create({
        tagId: id,
        projectId,
        title: `Тег ${id}`,
        type: null,
        prompt: null,
        isActive: true,
        isVisibleToManager: false,
        createdAt: null,
        updatedAt: null,
        values: valueIds.map((valueId) =>
            TagValue.create({
                tagValueId: valueId,
                tagId: id,
                value: `Значение ${valueId}`,
                description: null,
                color: null,
                position: null,
                isActive: true,
            }),
        ),
    });
}

interface SnapshotOptions {
    projectId?: string;
    title?: string;
    groups?: string[];
    metrics?: { id: string; groupId: string | null; grades: number[] }[];
    tags?: { id: string; values: string[] }[];
    summaryTypes?: string[];
}

function snapshot(options: SnapshotOptions = {}): ProjectReferenceSnapshot {
    const projectId = options.projectId ?? 'p1';
    return ProjectReferenceSnapshot.create({
        project: project(projectId, null, options.title),
        metricGroups: (options.groups ?? []).map((id) =>
            MetricGroup.create({
                groupId: id,
                projectId,
                name: `Группа ${id}`,
                color: null,
                isActive: true,
            }),
        ),
        metrics: (options.metrics ?? []).map((m) => metric(m.id, projectId, m.groupId, m.grades)),
        tags: (options.tags ?? []).map((t) => tag(t.id, projectId, t.values)),
        summaryTypes: (options.summaryTypes ?? []).map((id) =>
            SummaryType.create({
                summaryTypeId: id,
                projectId,
                title: `Саммари ${id}`,
                isActive: true,
            }),
        ),
    });
}

describe.skipIf(adminUrl === undefined)('ReferenceRepository', () => {
    const dbName = `ref_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repository: ReferenceRepository;

    async function rows<T>(query: string, values: unknown[] = []): Promise<T[]> {
        const result = await client.query(query, values);
        return result.rows as T[];
    }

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
        const transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        repository = new ReferenceRepository(transactions);
    }, 60_000);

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
        await client.query('DELETE FROM vocal_ai_metric_grades');
        await client.query('DELETE FROM vocal_ai_metrics');
        await client.query('DELETE FROM vocal_ai_metric_groups');
        await client.query('DELETE FROM vocal_ai_tag_values');
        await client.query('DELETE FROM vocal_ai_tags');
        await client.query('DELETE FROM vocal_ai_summary_types');
        await client.query('DELETE FROM vocal_ai_projects');
        await client.query('DELETE FROM vocal_ai_spaces');
        await client.query('DELETE FROM vocal_ai_campaigns');
    });

    describe('saveHierarchy', () => {
        it('upserts campaigns, spaces and projects with titles and space_id', async () => {
            await repository.saveHierarchy(
                [campaign(1)],
                [space(10, 1)],
                [project('p1', 10, 'Первый')],
            );
            await repository.saveHierarchy(
                [campaign(1, 'Переименована')],
                [space(10, 1, 'Новое')],
                [project('p1', 10, 'Новый')],
            );

            expect(await rows('SELECT campaign_id::text, title FROM vocal_ai_campaigns')).toEqual([
                { campaign_id: '1', title: 'Переименована' },
            ]);
            expect(await rows('SELECT space_id::text, title FROM vocal_ai_spaces')).toEqual([
                { space_id: '10', title: 'Новое' },
            ]);
            expect(
                await rows('SELECT project_id, title, space_id::text FROM vocal_ai_projects'),
            ).toEqual([{ project_id: 'p1', title: 'Новый', space_id: '10' }]);
        });

        it('deactivates spaces and projects missing from the snapshot and reactivates returned ones', async () => {
            await repository.saveHierarchy(
                [campaign(1)],
                [space(10, 1), space(11, 1)],
                [project('p1', 10), project('p2', 11)],
            );

            await repository.saveHierarchy([campaign(1)], [space(10, 1)], [project('p1', 10)]);

            const afterRemoval = {
                spaces: await rows(
                    'SELECT space_id::text, is_active FROM vocal_ai_spaces ORDER BY 1',
                ),
                projects: await rows(
                    'SELECT project_id, is_active FROM vocal_ai_projects ORDER BY 1',
                ),
            };
            expect(afterRemoval.spaces).toEqual([
                { space_id: '10', is_active: true },
                { space_id: '11', is_active: false },
            ]);
            expect(afterRemoval.projects).toEqual([
                { project_id: 'p1', is_active: true },
                { project_id: 'p2', is_active: false },
            ]);

            await repository.saveHierarchy(
                [campaign(1)],
                [space(10, 1), space(11, 1)],
                [project('p1', 10), project('p2', 11)],
            );

            expect(await rows('SELECT is_active FROM vocal_ai_spaces WHERE space_id = 11')).toEqual(
                [{ is_active: true }],
            );
            expect(
                await rows("SELECT is_active FROM vocal_ai_projects WHERE project_id = 'p2'"),
            ).toEqual([{ is_active: true }]);
        });
    });

    describe('saveProjectSnapshot', () => {
        it('writes settings, groups, metrics with grades, tags with values and summary types', async () => {
            await repository.saveProjectSnapshot(
                snapshot({
                    groups: ['100'],
                    metrics: [{ id: '200', groupId: '100', grades: [0, 5] }],
                    tags: [{ id: '300', values: ['301', '302'] }],
                    summaryTypes: ['400'],
                }),
            );

            expect(
                await rows(
                    'SELECT is_checklist_active, connection_title, connection_field1_title, max_metric_score, problem_call_mode, problem_call_threshold, reference_synced_at IS NOT NULL AS synced FROM vocal_ai_projects',
                ),
            ).toEqual([
                {
                    is_checklist_active: true,
                    connection_title: 'Подключение',
                    connection_field1_title: 'Поле 1',
                    max_metric_score: 10,
                    problem_call_mode: 'percent',
                    problem_call_threshold: 50,
                    synced: true,
                },
            ]);
            expect(await rows('SELECT group_id::text, name FROM vocal_ai_metric_groups')).toEqual([
                { group_id: '100', name: 'Группа 100' },
            ]);
            expect(
                await rows('SELECT metric_id::text, group_id::text FROM vocal_ai_metrics'),
            ).toEqual([{ metric_id: '200', group_id: '100' }]);
            expect(await rows('SELECT value FROM vocal_ai_metric_grades ORDER BY value')).toEqual([
                { value: 0 },
                { value: 5 },
            ]);
            expect(
                await rows('SELECT tag_value_id::text FROM vocal_ai_tag_values ORDER BY 1'),
            ).toEqual([{ tag_value_id: '301' }, { tag_value_id: '302' }]);
            expect(await rows('SELECT summary_type_id::text FROM vocal_ai_summary_types')).toEqual([
                { summary_type_id: '400' },
            ]);
        });

        it('overwrites attributes of entries created by ensure from a call', async () => {
            await client.query(
                "INSERT INTO vocal_ai_projects (project_id, title) VALUES ('p1', 'p1')",
            );
            await client.query(
                "INSERT INTO vocal_ai_metrics (metric_id, project_id, title) VALUES (200, 'p1', 'Заглушка')",
            );

            await repository.saveProjectSnapshot(
                snapshot({ metrics: [{ id: '200', groupId: null, grades: [1] }] }),
            );

            expect(await rows('SELECT title, max_score FROM vocal_ai_metrics')).toEqual([
                { title: 'Метрика 200', max_score: 5 },
            ]);
        });

        it('replaces metric grades entirely', async () => {
            await repository.saveProjectSnapshot(
                snapshot({ metrics: [{ id: '200', groupId: null, grades: [0, 1, 2] }] }),
            );
            await repository.saveProjectSnapshot(
                snapshot({ metrics: [{ id: '200', groupId: null, grades: [2, 3] }] }),
            );

            expect(await rows('SELECT value FROM vocal_ai_metric_grades ORDER BY value')).toEqual([
                { value: 2 },
                { value: 3 },
            ]);
        });

        it('deactivates entries missing from the snapshot without deleting them', async () => {
            await repository.saveProjectSnapshot(
                snapshot({
                    groups: ['100', '101'],
                    metrics: [
                        { id: '200', groupId: null, grades: [] },
                        { id: '201', groupId: null, grades: [] },
                    ],
                    tags: [{ id: '300', values: ['301', '302'] }],
                    summaryTypes: ['400', '401'],
                }),
            );

            await repository.saveProjectSnapshot(
                snapshot({
                    groups: ['100'],
                    metrics: [{ id: '200', groupId: null, grades: [] }],
                    tags: [{ id: '300', values: ['301'] }],
                    summaryTypes: ['400'],
                }),
            );

            expect(
                await rows(
                    'SELECT group_id::text, is_active FROM vocal_ai_metric_groups ORDER BY 1',
                ),
            ).toEqual([
                { group_id: '100', is_active: true },
                { group_id: '101', is_active: false },
            ]);
            expect(
                await rows('SELECT metric_id::text, is_active FROM vocal_ai_metrics ORDER BY 1'),
            ).toEqual([
                { metric_id: '200', is_active: true },
                { metric_id: '201', is_active: false },
            ]);
            expect(
                await rows(
                    'SELECT tag_value_id::text, is_active FROM vocal_ai_tag_values ORDER BY 1',
                ),
            ).toEqual([
                { tag_value_id: '301', is_active: true },
                { tag_value_id: '302', is_active: false },
            ]);
            expect(
                await rows(
                    'SELECT summary_type_id::text, is_active FROM vocal_ai_summary_types ORDER BY 1',
                ),
            ).toEqual([
                { summary_type_id: '400', is_active: true },
                { summary_type_id: '401', is_active: false },
            ]);
        });

        it('does not touch reference data of other projects', async () => {
            await repository.saveProjectSnapshot(snapshot({ projectId: 'p2', groups: ['500'] }));

            await repository.saveProjectSnapshot(snapshot({ projectId: 'p1', groups: ['100'] }));

            expect(
                await rows('SELECT is_active FROM vocal_ai_metric_groups WHERE group_id = 500'),
            ).toEqual([{ is_active: true }]);
        });

        it('takes over an entry that ensure attached to another project', async () => {
            await repository.saveProjectSnapshot(snapshot({ groups: ['100'] }));
            // Запись, созданная ensure под другим проектом, перезаписывается снимком.
            await client.query(
                "INSERT INTO vocal_ai_projects (project_id, title) VALUES ('p9', 'p9')",
            );
            await client.query(
                "INSERT INTO vocal_ai_tags (tag_id, project_id, title) VALUES (300, 'p9', 'чужой')",
            );

            await expect(
                repository.saveProjectSnapshot(
                    snapshot({
                        title: 'Изменён',
                        groups: ['100', '101'],
                        tags: [{ id: '300', values: ['1'] }],
                    }),
                ),
            ).resolves.toBeUndefined();

            expect(await rows('SELECT project_id FROM vocal_ai_tags WHERE tag_id = 300')).toEqual([
                { project_id: 'p1' },
            ]);
        });
    });

    describe('isProjectReferenceSynced', () => {
        it('is false for a missing project', async () => {
            expect(await repository.isProjectReferenceSynced('nope')).toBe(false);
        });

        it('is false for a project without reference_synced_at', async () => {
            await client.query(
                "INSERT INTO vocal_ai_projects (project_id, title) VALUES ('p1', 'p1')",
            );
            expect(await repository.isProjectReferenceSynced('p1')).toBe(false);
        });

        it('is true after saveProjectSnapshot', async () => {
            await repository.saveProjectSnapshot(snapshot());
            expect(await repository.isProjectReferenceSynced('p1')).toBe(true);
        });
    });
});
