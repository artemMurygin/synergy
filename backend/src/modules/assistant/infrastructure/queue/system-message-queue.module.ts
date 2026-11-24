import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import type { DefaultJobOptions } from 'bullmq';
import { ASSISTANT_CONFIG } from '../../assistant.config';
import { SYSTEM_MESSAGE_QUEUE_NAME } from './system-message-queue.constants';

const COMPLETED_RETENTION_COUNT = 100;
const FAILED_RETENTION_COUNT = 500;

/** A fixed delay between attempts, as many attempts as fit into the deadline (plus the first one). */
export function systemMessageJobOptions(): DefaultJobOptions {
    const retryMs = ASSISTANT_CONFIG.base.systemMessageRetryMs;
    const deadlineMs = ASSISTANT_CONFIG.base.systemMessageDeadlineMs;
    return {
        attempts: Math.ceil(deadlineMs / retryMs) + 1,
        backoff: { type: 'fixed', delay: retryMs },
        removeOnComplete: COMPLETED_RETENTION_COUNT,
        removeOnFail: FAILED_RETENTION_COUNT,
    };
}

// Подключение к Redis — в общем QueueRootModule; здесь только очередь сообщений системы.
@Module({
    imports: [
        BullModule.registerQueueAsync({
            name: SYSTEM_MESSAGE_QUEUE_NAME,
            useFactory: () => ({
                defaultJobOptions: systemMessageJobOptions(),
            }),
        }),
    ],
    exports: [BullModule],
})
export class SystemMessageQueueModule {}
