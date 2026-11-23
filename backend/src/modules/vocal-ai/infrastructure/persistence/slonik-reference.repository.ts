import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../database/postgres/transaction-runner.port';
import type { ProjectReferenceSnapshot } from '../../domain/entities/reference/project-reference-snapshot';
import type { ReferenceCampaign } from '../../domain/entities/reference/reference-campaign.entity';
import type { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import type { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import { ReferenceRepositoryPort } from '../../domain/ports/reference-repository.port';

const syncedRow = z.object({ synced: z.boolean() });

function toTimestamp(value: Date | null): string | null {
    return value === null ? null : value.toISOString();
}

function toStringIds(values: readonly (string | number)[]): string[] {
    return values.map((value) => String(value));
}

@Injectable()
export class ReferenceRepository extends ReferenceRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async saveHierarchy(
        campaigns: readonly ReferenceCampaign[],
        spaces: readonly ReferenceSpace[],
        projects: readonly ReferenceProject[],
    ): Promise<void> {
        await this.transactions.run(async () => {
            const executor = this.transactions.executor();

            if (campaigns.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_campaigns (campaign_id, title, synced_at)
                    SELECT c.campaign_id::bigint, c.title, now()
                    FROM ${sql.unnest(
                        campaigns.map((campaign) => [String(campaign.campaignId), campaign.title]),
                        ['text', 'text'],
                    )} AS c (campaign_id, title)
                    ON CONFLICT (campaign_id) DO UPDATE SET
                        title = EXCLUDED.title,
                        synced_at = EXCLUDED.synced_at`);
            }

            if (spaces.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_spaces
                        (space_id, campaign_id, title, description, created_at, is_active, synced_at)
                    SELECT s.space_id::bigint, s.campaign_id::bigint, s.title, s.description,
                           s.created_at, true, now()
                    FROM ${sql.unnest(
                        spaces.map((space) => [
                            String(space.spaceId),
                            String(space.campaignId),
                            space.title,
                            space.description,
                            toTimestamp(space.sourceCreatedAt),
                        ]),
                        ['text', 'text', 'text', 'text', 'timestamptz'],
                    )} AS s (space_id, campaign_id, title, description, created_at)
                    ON CONFLICT (space_id) DO UPDATE SET
                        campaign_id = EXCLUDED.campaign_id,
                        title = EXCLUDED.title,
                        description = EXCLUDED.description,
                        created_at = EXCLUDED.created_at,
                        is_active = true,
                        synced_at = EXCLUDED.synced_at`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_spaces SET is_active = false
                WHERE is_active AND space_id <> ALL(${sql.array(
                    toStringIds(spaces.map((space) => space.spaceId)),
                    'int8',
                )})`);

            if (projects.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_projects
                        (project_id, title, space_id, description, total_calls, is_active)
                    SELECT p.project_id, p.title, p.space_id::bigint, p.description,
                           p.total_calls, true
                    FROM ${sql.unnest(
                        projects.map((project) => [
                            project.projectId,
                            project.title,
                            project.spaceId === null ? null : String(project.spaceId),
                            project.description,
                            project.totalCalls,
                        ]),
                        ['text', 'text', 'text', 'text', 'int4'],
                    )} AS p (project_id, title, space_id, description, total_calls)
                    ON CONFLICT (project_id) DO UPDATE SET
                        title = EXCLUDED.title,
                        space_id = EXCLUDED.space_id,
                        description = EXCLUDED.description,
                        total_calls = EXCLUDED.total_calls,
                        is_active = true`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_projects SET is_active = false
                WHERE is_active AND project_id <> ALL(${sql.array(
                    projects.map((project) => project.projectId),
                    'text',
                )})`);
        });
    }

    async saveProjectSnapshot(snapshot: ProjectReferenceSnapshot): Promise<void> {
        const { project } = snapshot;
        const projectId = project.projectId;
        const { settings } = project;
        const titles = settings.fieldTitles;

        await this.transactions.run(async () => {
            const executor = this.transactions.executor();

            // space_id is written only when the space is known, so a project can be saved before the hierarchy.
            await executor.query(sql.unsafe`
                INSERT INTO vocal_ai_projects
                    (project_id, title, space_id, description, total_calls, is_checklist_active,
                     connection_id, connection_title, connection_field1_title,
                     connection_field2_title, connection_field3_title, connection_field4_title,
                     connection_field5_title, connection_field6_title, connection_field_ai_title,
                     min_metric_score, max_metric_score, problem_call_mode,
                     problem_call_threshold, problem_call_unit, is_active)
                VALUES (${projectId}, ${project.title},
                    (SELECT space_id FROM vocal_ai_spaces WHERE space_id = ${project.spaceId}::bigint),
                    ${project.description}, ${project.totalCalls}, ${settings.isChecklistActive},
                    ${settings.connectionId}, ${settings.connectionTitle}, ${titles.field1},
                    ${titles.field2}, ${titles.field3}, ${titles.field4}, ${titles.field5},
                    ${titles.field6}, ${titles.fieldAi}, ${settings.minMetricScore},
                    ${settings.maxMetricScore}, ${settings.problemCall.mode},
                    ${settings.problemCall.threshold}, ${settings.problemCall.unit}, true)
                ON CONFLICT (project_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    space_id = COALESCE(EXCLUDED.space_id, vocal_ai_projects.space_id),
                    description = EXCLUDED.description,
                    total_calls = EXCLUDED.total_calls,
                    is_checklist_active = EXCLUDED.is_checklist_active,
                    connection_id = EXCLUDED.connection_id,
                    connection_title = EXCLUDED.connection_title,
                    connection_field1_title = EXCLUDED.connection_field1_title,
                    connection_field2_title = EXCLUDED.connection_field2_title,
                    connection_field3_title = EXCLUDED.connection_field3_title,
                    connection_field4_title = EXCLUDED.connection_field4_title,
                    connection_field5_title = EXCLUDED.connection_field5_title,
                    connection_field6_title = EXCLUDED.connection_field6_title,
                    connection_field_ai_title = EXCLUDED.connection_field_ai_title,
                    min_metric_score = EXCLUDED.min_metric_score,
                    max_metric_score = EXCLUDED.max_metric_score,
                    problem_call_mode = EXCLUDED.problem_call_mode,
                    problem_call_threshold = EXCLUDED.problem_call_threshold,
                    problem_call_unit = EXCLUDED.problem_call_unit,
                    is_active = true`);

            const { metricGroups, metrics, tags, summaryTypes } = snapshot;

            if (metricGroups.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_metric_groups (group_id, project_id, name, color, is_active)
                    SELECT g.group_id::bigint, g.project_id, g.name, g.color, g.is_active
                    FROM ${sql.unnest(
                        metricGroups.map((group) => [
                            group.groupId,
                            projectId,
                            group.name,
                            group.color,
                            group.isActive,
                        ]),
                        ['text', 'text', 'text', 'text', 'bool'],
                    )} AS g (group_id, project_id, name, color, is_active)
                    ON CONFLICT (group_id) DO UPDATE SET
                        project_id = EXCLUDED.project_id,
                        name = EXCLUDED.name,
                        color = EXCLUDED.color,
                        is_active = EXCLUDED.is_active`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_metric_groups SET is_active = false
                WHERE project_id = ${projectId} AND is_active
                    AND group_id <> ALL(${sql.array(
                        metricGroups.map((group) => group.groupId),
                        'int8',
                    )})`);

            if (metrics.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_metrics
                        (metric_id, project_id, group_id, title, description, examples,
                         recommendations_prompt, exceptions, color, min_score, max_score,
                         is_sum_score, is_recommendations_active, is_active, created_at)
                    SELECT m.metric_id::bigint, m.project_id, m.group_id::bigint, m.title,
                           m.description, m.examples, m.recommendations_prompt, m.exceptions,
                           m.color, m.min_score, m.max_score, m.is_sum_score,
                           m.is_recommendations_active, m.is_active, m.created_at
                    FROM ${sql.unnest(
                        metrics.map((metric) => [
                            metric.metricId,
                            projectId,
                            metric.groupId,
                            metric.title,
                            metric.description,
                            metric.examples,
                            metric.recommendationsPrompt,
                            metric.exceptions,
                            metric.color,
                            metric.minScore,
                            metric.maxScore,
                            metric.isSumScore,
                            metric.isRecommendationsActive,
                            metric.isActive,
                            toTimestamp(metric.sourceCreatedAt),
                        ]),
                        [
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'float8',
                            'float8',
                            'bool',
                            'bool',
                            'bool',
                            'timestamptz',
                        ],
                    )} AS m (metric_id, project_id, group_id, title, description, examples,
                        recommendations_prompt, exceptions, color, min_score, max_score,
                        is_sum_score, is_recommendations_active, is_active, created_at)
                    ON CONFLICT (metric_id) DO UPDATE SET
                        project_id = EXCLUDED.project_id,
                        group_id = EXCLUDED.group_id,
                        title = EXCLUDED.title,
                        description = EXCLUDED.description,
                        examples = EXCLUDED.examples,
                        recommendations_prompt = EXCLUDED.recommendations_prompt,
                        exceptions = EXCLUDED.exceptions,
                        color = EXCLUDED.color,
                        min_score = EXCLUDED.min_score,
                        max_score = EXCLUDED.max_score,
                        is_sum_score = EXCLUDED.is_sum_score,
                        is_recommendations_active = EXCLUDED.is_recommendations_active,
                        is_active = EXCLUDED.is_active,
                        created_at = EXCLUDED.created_at`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_metrics SET is_active = false
                WHERE project_id = ${projectId} AND is_active
                    AND metric_id <> ALL(${sql.array(
                        metrics.map((metric) => metric.metricId),
                        'int8',
                    )})`);

            // Grades are replaced as a whole for every metric of the project.
            await executor.query(sql.unsafe`
                DELETE FROM vocal_ai_metric_grades
                WHERE metric_id IN (SELECT metric_id FROM vocal_ai_metrics WHERE project_id = ${projectId})`);
            const gradeRows = metrics.flatMap((metric) =>
                metric.grades.map((grade) => [metric.metricId, grade.value, grade.description]),
            );
            if (gradeRows.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_metric_grades (metric_id, value, description)
                    SELECT g.metric_id::bigint, g.value, g.description
                    FROM ${sql.unnest(gradeRows, ['text', 'float8', 'text'])}
                        AS g (metric_id, value, description)`);
            }

            if (tags.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_tags
                        (tag_id, project_id, title, type, prompt, is_active,
                         is_visible_to_manager, created_at, updated_at)
                    SELECT t.tag_id::bigint, t.project_id, t.title, t.type, t.prompt, t.is_active,
                           t.is_visible_to_manager, t.created_at, t.updated_at
                    FROM ${sql.unnest(
                        tags.map((tag) => [
                            tag.tagId,
                            projectId,
                            tag.title,
                            tag.type,
                            tag.prompt,
                            tag.isActive,
                            tag.isVisibleToManager,
                            toTimestamp(tag.sourceCreatedAt),
                            toTimestamp(tag.sourceUpdatedAt),
                        ]),
                        [
                            'text',
                            'text',
                            'text',
                            'text',
                            'text',
                            'bool',
                            'bool',
                            'timestamptz',
                            'timestamptz',
                        ],
                    )} AS t (tag_id, project_id, title, type, prompt, is_active,
                        is_visible_to_manager, created_at, updated_at)
                    ON CONFLICT (tag_id) DO UPDATE SET
                        project_id = EXCLUDED.project_id,
                        title = EXCLUDED.title,
                        type = EXCLUDED.type,
                        prompt = EXCLUDED.prompt,
                        is_active = EXCLUDED.is_active,
                        is_visible_to_manager = EXCLUDED.is_visible_to_manager,
                        created_at = EXCLUDED.created_at,
                        updated_at = EXCLUDED.updated_at`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_tags SET is_active = false
                WHERE project_id = ${projectId} AND is_active
                    AND tag_id <> ALL(${sql.array(
                        tags.map((tag) => tag.tagId),
                        'int8',
                    )})`);

            const tagValues = tags.flatMap((tag) => tag.values);
            if (tagValues.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_tag_values
                        (tag_value_id, tag_id, value, description, color, position, is_active)
                    SELECT v.tag_value_id::bigint, v.tag_id::bigint, v.value, v.description,
                           v.color, v.position, v.is_active
                    FROM ${sql.unnest(
                        tagValues.map((value) => [
                            value.tagValueId,
                            value.tagId,
                            value.value,
                            value.description,
                            value.color,
                            value.position,
                            value.isActive,
                        ]),
                        ['text', 'text', 'text', 'text', 'text', 'int4', 'bool'],
                    )} AS v (tag_value_id, tag_id, value, description, color, position, is_active)
                    ON CONFLICT (tag_value_id) DO UPDATE SET
                        tag_id = EXCLUDED.tag_id,
                        value = EXCLUDED.value,
                        description = EXCLUDED.description,
                        color = EXCLUDED.color,
                        position = EXCLUDED.position,
                        is_active = EXCLUDED.is_active`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_tag_values SET is_active = false
                WHERE is_active
                    AND tag_id IN (SELECT tag_id FROM vocal_ai_tags WHERE project_id = ${projectId})
                    AND tag_value_id <> ALL(${sql.array(
                        tagValues.map((value) => value.tagValueId),
                        'int8',
                    )})`);

            if (summaryTypes.length > 0) {
                await executor.query(sql.unsafe`
                    INSERT INTO vocal_ai_summary_types (summary_type_id, project_id, title, is_active)
                    SELECT s.summary_type_id::bigint, s.project_id, s.title, s.is_active
                    FROM ${sql.unnest(
                        summaryTypes.map((type) => [
                            type.summaryTypeId,
                            type.projectId,
                            type.title,
                            type.isActive,
                        ]),
                        ['text', 'text', 'text', 'bool'],
                    )} AS s (summary_type_id, project_id, title, is_active)
                    ON CONFLICT (summary_type_id) DO UPDATE SET
                        project_id = EXCLUDED.project_id,
                        title = EXCLUDED.title,
                        is_active = EXCLUDED.is_active`);
            }
            await executor.query(sql.unsafe`
                UPDATE vocal_ai_summary_types SET is_active = false
                WHERE project_id = ${projectId} AND is_active
                    AND summary_type_id <> ALL(${sql.array(
                        summaryTypes.map((type) => type.summaryTypeId),
                        'int8',
                    )})`);

            await executor.query(sql.unsafe`
                UPDATE vocal_ai_projects SET reference_synced_at = now()
                WHERE project_id = ${projectId}`);
        });
    }

    async isProjectReferenceSynced(projectId: string): Promise<boolean> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT reference_synced_at IS NOT NULL AS synced
            FROM vocal_ai_projects WHERE project_id = ${projectId}`);
        return row === null ? false : syncedRow.parse(row).synced;
    }
}
