import { Processor } from '@nestjs/bullmq';
import { PinoLogger } from 'nestjs-pino';
import { VocalAiSettings } from '../../infrastructure/config/vocal-ai-settings';
import { SyncReferenceDataUseCase } from '../../application/use-cases/sync-reference-data.use-case';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

@Processor(QUEUE_NAMES.VOCAL_AI_REFERENCE)
export class VocalAiReferenceProcessor extends GracefulWorkerHost {
    constructor(
        private readonly syncReferenceData: SyncReferenceDataUseCase,
        private readonly settings: VocalAiSettings,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiReferenceProcessor.name);
    }

    async process(): Promise<void> {
        const { projectIds } = this.settings;
        if (projectIds.length === 0) {
            return;
        }
        const result = await this.syncReferenceData.execute(projectIds);
        this.logger.info(
            {
                syncedProjectsCount: result.syncedProjects.length,
                failedProjects: result.failedProjects,
            },
            'Vocal AI reference sync completed',
        );
    }
}
