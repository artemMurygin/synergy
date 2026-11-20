import type { ProjectReferenceSnapshot } from '../entities/reference/project-reference-snapshot';
import type { ReferenceCampaign } from '../entities/reference/reference-campaign.entity';
import type { ReferenceProject } from '../entities/reference/reference-project.entity';
import type { ReferenceSpace } from '../entities/reference/reference-space.entity';

export abstract class ReferenceRepositoryPort {
    /** Upserts the campaign -> space -> project hierarchy. */
    abstract saveHierarchy(
        campaigns: readonly ReferenceCampaign[],
        spaces: readonly ReferenceSpace[],
        projects: readonly ReferenceProject[],
    ): Promise<void>;

    /**
     * Upserts the project reference data: metric grades are replaced, entries missing from the
     * snapshot become inactive, `reference_synced_at` is set to now.
     */
    abstract saveProjectSnapshot(snapshot: ProjectReferenceSnapshot): Promise<void>;

    abstract isProjectReferenceSynced(projectId: string): Promise<boolean>;
}
