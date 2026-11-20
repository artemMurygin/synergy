import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ReferenceHierarchy } from '../../domain/entities/reference/reference-hierarchy';
import type { ReferenceProject } from '../../domain/entities/reference/reference-project.entity';
import type { ReferenceSpace } from '../../domain/entities/reference/reference-space.entity';
import { ReferenceRepositoryPort } from '../../domain/ports/reference-repository.port';
import { VocalAiGatewayPort } from '../../domain/ports/vocal-ai-gateway.port';

export interface SyncReferenceDataResult {
    syncedProjects: string[];
    failedProjects: string[];
}

@Injectable()
export class SyncReferenceDataUseCase {
    constructor(
        private readonly vocalAiGateway: VocalAiGatewayPort,
        private readonly referenceRepository: ReferenceRepositoryPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SyncReferenceDataUseCase.name);
    }

    /**
     * Loads the campaign/space/project hierarchy, then the reference snapshot of each project.
     * A failing project does not stop the others and keeps its previously saved reference data.
     * A hierarchy failure is propagated: nothing was loaded yet.
     */
    async execute(projectIds: readonly string[]): Promise<SyncReferenceDataResult> {
        await this.syncHierarchy();

        const syncedProjects: string[] = [];
        const failedProjects: string[] = [];
        for (const projectId of projectIds) {
            try {
                const snapshot = await this.vocalAiGateway.getProjectReference(projectId);
                await this.referenceRepository.saveProjectSnapshot(snapshot);
                syncedProjects.push(projectId);
            } catch (error) {
                failedProjects.push(projectId);
                this.logger.warn(
                    { projectId, err: error },
                    'Project reference sync failed, previous reference data kept',
                );
            }
        }
        this.logger.info(
            { syncedCount: syncedProjects.length, failedCount: failedProjects.length },
            'Reference data sync completed',
        );
        return { syncedProjects, failedProjects };
    }

    private async syncHierarchy(): Promise<void> {
        const campaigns = await this.vocalAiGateway.listCampaigns();
        const spaces: ReferenceSpace[] = [];
        const projects: ReferenceProject[] = [];
        for (const campaign of campaigns) {
            const campaignSpaces = await this.vocalAiGateway.listSpaces(campaign.campaignId);
            spaces.push(...campaignSpaces);
            for (const space of campaignSpaces) {
                projects.push(...(await this.vocalAiGateway.listProjects(space.spaceId)));
            }
        }
        const hierarchy = ReferenceHierarchy.create({ campaigns, spaces, projects });
        await this.referenceRepository.saveHierarchy(
            hierarchy.campaigns,
            hierarchy.spaces,
            hierarchy.projects,
        );
    }
}
