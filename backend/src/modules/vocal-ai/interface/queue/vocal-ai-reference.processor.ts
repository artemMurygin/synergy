import { Processor } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../../../../shared/config/env.schema';
import { SyncReferenceDataUseCase } from '../../application/use-cases/sync-reference-data.use-case';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { QUEUE_NAMES } from '../../infrastructure/queue/queue.constants';

@Processor(QUEUE_NAMES.VOCAL_AI_REFERENCE)
export class VocalAiReferenceProcessor extends GracefulWorkerHost {
    constructor(
        private readonly syncReferenceData: SyncReferenceDataUseCase,
        private readonly config: ConfigService<Env, true>,
        private readonly logger: PinoLogger,
    ) {
        super();
        this.logger.setContext(VocalAiReferenceProcessor.name);
    }

    async process(): Promise<void> {
        const projectIds = this.config.get('VOCAL_AI_PROJECT_IDS', { infer: true });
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
