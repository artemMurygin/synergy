import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { MetricGroup } from './metric-group.entity';
import type { Metric } from './metric.entity';
import type { ReferenceProject } from './reference-project.entity';
import type { SummaryType } from './summary-type.entity';
import type { Tag } from './tag.entity';

export interface ProjectReferenceSnapshotProps {
    project: ReferenceProject;
    metricGroups: readonly MetricGroup[];
    metrics: readonly Metric[];
    tags: readonly Tag[];
    summaryTypes: readonly SummaryType[];
}

/** Aggregate: the current reference data of one project (root: ReferenceProject). */
export class ProjectReferenceSnapshot {
    readonly project: ReferenceProject;

    readonly metricGroups: readonly MetricGroup[];

    readonly metrics: readonly Metric[];

    readonly tags: readonly Tag[];

    readonly summaryTypes: readonly SummaryType[];

    private constructor(props: ProjectReferenceSnapshotProps) {
        this.project = props.project;
        this.metricGroups = [...props.metricGroups];
        this.metrics = [...props.metrics];
        this.tags = [...props.tags];
        this.summaryTypes = [...props.summaryTypes];
        this.validate();
    }

    static create(props: ProjectReferenceSnapshotProps): ProjectReferenceSnapshot {
        return new ProjectReferenceSnapshot(props);
    }

    private validate(): void {
        const { projectId } = this.project;
        const groupIds = new Set<string>();
        for (const group of this.metricGroups) {
            if (group.projectId !== projectId) {
                throw new ArgumentInvalidError(
                    `Metric group ${group.groupId} belongs to project ${group.projectId}, not ${projectId}`,
                );
            }
            groupIds.add(group.groupId);
        }
        for (const metric of this.metrics) {
            if (metric.projectId !== projectId) {
                throw new ArgumentInvalidError(
                    `Metric ${metric.metricId} belongs to project ${metric.projectId}, not ${projectId}`,
                );
            }
            if (metric.groupId !== null && !groupIds.has(metric.groupId)) {
                throw new ArgumentInvalidError(
                    `Metric ${metric.metricId} refers to group ${metric.groupId} outside project ${projectId}`,
                );
            }
        }
        const valueOwners = new Map<string, string>();
        for (const tag of this.tags) {
            if (tag.projectId !== projectId) {
                throw new ArgumentInvalidError(
                    `Tag ${tag.tagId} belongs to project ${tag.projectId}, not ${projectId}`,
                );
            }
            for (const value of tag.values) {
                const owner = valueOwners.get(value.tagValueId);
                if (owner !== undefined) {
                    throw new ArgumentInvalidError(
                        `Tag value ${value.tagValueId} belongs to tags ${owner} and ${tag.tagId}`,
                    );
                }
                valueOwners.set(value.tagValueId, tag.tagId);
            }
        }
        for (const summaryType of this.summaryTypes) {
            if (summaryType.projectId !== null && summaryType.projectId !== projectId) {
                throw new ArgumentInvalidError(
                    `Summary type ${summaryType.summaryTypeId} belongs to another project`,
                );
            }
        }
    }
}
