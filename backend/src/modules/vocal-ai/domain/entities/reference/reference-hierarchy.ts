import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { ReferenceCampaign } from './reference-campaign.entity';
import type { ReferenceProject } from './reference-project.entity';
import type { ReferenceSpace } from './reference-space.entity';

export interface ReferenceHierarchyProps {
    campaigns: readonly ReferenceCampaign[];
    spaces: readonly ReferenceSpace[];
    projects: readonly ReferenceProject[];
}

/** Aggregate: campaigns -> spaces -> projects (root: ReferenceCampaign). */
export class ReferenceHierarchy {
    readonly campaigns: readonly ReferenceCampaign[];

    readonly spaces: readonly ReferenceSpace[];

    readonly projects: readonly ReferenceProject[];

    private constructor(props: ReferenceHierarchyProps) {
        this.campaigns = [...props.campaigns];
        this.spaces = [...props.spaces];
        this.projects = [...props.projects];
        this.validate();
    }

    static create(props: ReferenceHierarchyProps): ReferenceHierarchy {
        return new ReferenceHierarchy(props);
    }

    private validate(): void {
        const campaignIds = new Set(this.campaigns.map((campaign) => campaign.campaignId));
        const spaceIds = new Set<number>();
        for (const space of this.spaces) {
            if (spaceIds.has(space.spaceId)) {
                throw new ArgumentInvalidError(
                    `Space ${String(space.spaceId)} belongs to more than one campaign`,
                );
            }
            spaceIds.add(space.spaceId);
            if (!campaignIds.has(space.campaignId)) {
                throw new ArgumentInvalidError(
                    `Space ${String(space.spaceId)} refers to unknown campaign ${String(space.campaignId)}`,
                );
            }
        }
        for (const project of this.projects) {
            if (project.spaceId !== null && !spaceIds.has(project.spaceId)) {
                throw new ArgumentInvalidError(
                    `Project ${project.projectId} refers to unknown space ${String(project.spaceId)}`,
                );
            }
        }
    }
}
