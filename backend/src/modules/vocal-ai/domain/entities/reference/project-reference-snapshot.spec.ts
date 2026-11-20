import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import { MetricGrade } from '../../value-objects/metric-grade.value-object';
import { ProjectSettings } from '../../value-objects/project-settings.value-object';
import { MetricGroup } from './metric-group.entity';
import { Metric } from './metric.entity';
import { ProjectReferenceSnapshot } from './project-reference-snapshot';
import { ReferenceCampaign } from './reference-campaign.entity';
import { ReferenceHierarchy } from './reference-hierarchy';
import { ReferenceProject } from './reference-project.entity';
import { ReferenceSpace } from './reference-space.entity';
import { SummaryType } from './summary-type.entity';
import { TagValue } from './tag-value.entity';
import { Tag } from './tag.entity';

const settings = new ProjectSettings({
    isChecklistActive: true,
    connectionId: null,
    connectionTitle: null,
    fieldTitles: {
        field1: null,
        field2: null,
        field3: null,
        field4: null,
        field5: null,
        field6: null,
        fieldAi: null,
    },
    minMetricScore: 0,
    maxMetricScore: 10,
    problemCall: { mode: 'percent', threshold: null, unit: '%' },
});

function project(projectId = 'p1'): ReferenceProject {
    return ReferenceProject.create({
        projectId,
        spaceId: 10,
        title: 'Проект',
        description: null,
        totalCalls: 0,
        settings,
        isActive: true,
    });
}

function group(groupId: string, projectId = 'p1'): MetricGroup {
    return MetricGroup.create({ groupId, projectId, name: 'Группа', color: null, isActive: true });
}

function metric(groupId: string | null, projectId = 'p1'): Metric {
    return Metric.create({
        metricId: 'm1',
        projectId,
        groupId,
        title: 'Метрика',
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
        grades: [new MetricGrade({ value: 1, description: null })],
    });
}

function tag(tagId: string, valueIds: string[]): Tag {
    return Tag.create({
        tagId,
        projectId: 'p1',
        title: `Тег ${tagId}`,
        type: null,
        prompt: null,
        isActive: true,
        isVisibleToManager: true,
        createdAt: null,
        updatedAt: null,
        values: valueIds.map((tagValueId) =>
            TagValue.create({
                tagValueId,
                tagId,
                value: tagValueId,
                description: null,
                color: null,
                position: 0,
                isActive: true,
            }),
        ),
    });
}

const summaryType = SummaryType.create({
    summaryTypeId: 's1',
    projectId: 'p1',
    title: 'Итог',
    isActive: true,
});

describe('ProjectReferenceSnapshot', () => {
    it('accepts a metric that refers to a group of the same project', () => {
        const snapshot = ProjectReferenceSnapshot.create({
            project: project(),
            metricGroups: [group('g1')],
            metrics: [metric('g1')],
            tags: [tag('t1', ['1'])],
            summaryTypes: [summaryType],
        });

        expect(snapshot.project.projectId).toBe('p1');
        expect(snapshot.metrics).toHaveLength(1);
    });

    it('rejects a metric that refers to an unknown group', () => {
        expect(() =>
            ProjectReferenceSnapshot.create({
                project: project(),
                metricGroups: [group('g1')],
                metrics: [metric('g2')],
                tags: [],
                summaryTypes: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects a metric of another project', () => {
        expect(() =>
            ProjectReferenceSnapshot.create({
                project: project(),
                metricGroups: [group('g1')],
                metrics: [metric('g1', 'p2')],
                tags: [],
                summaryTypes: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects a tag value that belongs to two tags', () => {
        expect(() =>
            ProjectReferenceSnapshot.create({
                project: project(),
                metricGroups: [],
                metrics: [],
                tags: [tag('t1', ['1']), tag('t2', ['1'])],
                summaryTypes: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });
});

describe('ReferenceHierarchy', () => {
    const campaign = (id: number): ReferenceCampaign =>
        ReferenceCampaign.create({ campaignId: id, title: `К${String(id)}` });
    const space = (id: number, campaignId: number): ReferenceSpace =>
        ReferenceSpace.create({
            spaceId: id,
            campaignId,
            title: `П${String(id)}`,
            description: null,
            createdAt: null,
            isActive: true,
        });

    it('accepts spaces of known campaigns', () => {
        const hierarchy = ReferenceHierarchy.create({
            campaigns: [campaign(1)],
            spaces: [space(10, 1)],
            projects: [project()],
        });

        expect(hierarchy.spaces).toHaveLength(1);
    });

    it('rejects a space of an unknown campaign', () => {
        expect(() =>
            ReferenceHierarchy.create({
                campaigns: [campaign(1)],
                spaces: [space(10, 2)],
                projects: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects a space listed under two campaigns', () => {
        expect(() =>
            ReferenceHierarchy.create({
                campaigns: [campaign(1), campaign(2)],
                spaces: [space(10, 1), space(10, 2)],
                projects: [],
            }),
        ).toThrow(ArgumentInvalidError);
    });
});
