import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ScreeningQueuePort } from '../../domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';

/** При старте возвращает в очередь шаг каждой queued/running задачи; jobId делает повтор безопасным. */
@Injectable()
export class ScreeningRecoveryOnBoot implements OnApplicationBootstrap {
    constructor(
        private readonly screenings: ScreeningRepositoryPort,
        private readonly queue: ScreeningQueuePort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(ScreeningRecoveryOnBoot.name);
    }

    async onApplicationBootstrap(): Promise<void> {
        const active = await this.screenings.findAllActive();
        for (const screening of active) {
            try {
                await this.queue.enqueueStep(screening.id);
            } catch (error: unknown) {
                this.logger.error(
                    { screeningId: screening.id, err: error },
                    'Failed to re-enqueue a screening step',
                );
            }
        }
    }
}
