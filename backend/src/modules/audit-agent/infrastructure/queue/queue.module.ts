import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AUDIT_AGENT_CONFIG } from '../../audit-agent.config';
import { AuditQueuePort } from '../../domain/ports/audit-queue.port';
import { NotificationQueuePort } from '../../domain/ports/notification-queue.port';
import { AuditQueueAdapter } from './audit-queue.adapter';
import { DealSyncScheduler } from './deal-sync-scheduler';
import { NotificationQueueAdapter } from './notification-queue.adapter';
import { queueJobsGaugeProvider } from './queue-metrics';
import { QUEUE_NAMES } from './queue.constants';

const COMPLETED_RETENTION_COUNT = 1000;
const FAILED_RETENTION_COUNT = 5000;

@Module({
    imports: [
        BullModule.registerQueueAsync(
            {
                name: QUEUE_NAMES.DEAL_SYNC,
                useFactory: () => ({
                    defaultJobOptions: {
                        attempts: AUDIT_AGENT_CONFIG.base.dealSync.attempts,
                        backoff: {
                            type: 'exponential',
                            delay: AUDIT_AGENT_CONFIG.base.dealSync.backoffMs,
                        },
                        removeOnComplete: COMPLETED_RETENTION_COUNT,
                        removeOnFail: FAILED_RETENTION_COUNT,
                    },
                }),
            },
            {
                name: QUEUE_NAMES.AUDIT,
                useFactory: () => ({
                    defaultJobOptions: {
                        attempts: AUDIT_AGENT_CONFIG.base.audit.attempts,
                        backoff: {
                            type: 'exponential',
                            delay: AUDIT_AGENT_CONFIG.base.audit.backoffMs,
                        },
                        removeOnComplete: true,
                        removeOnFail: true,
                    },
                }),
            },
            {
                name: QUEUE_NAMES.NOTIFICATION,
                useFactory: () => ({
                    defaultJobOptions: {
                        attempts: AUDIT_AGENT_CONFIG.base.notification.attempts,
                        backoff: {
                            type: 'exponential',
                            delay: AUDIT_AGENT_CONFIG.base.notification.backoffMs,
                        },
                        removeOnComplete: COMPLETED_RETENTION_COUNT,
                        removeOnFail: FAILED_RETENTION_COUNT,
                    },
                }),
            },
        ),
    ],
    providers: [
        { provide: AuditQueuePort, useClass: AuditQueueAdapter },
        { provide: NotificationQueuePort, useClass: NotificationQueueAdapter },
        DealSyncScheduler,
        queueJobsGaugeProvider,
    ],
    exports: [AuditQueuePort, NotificationQueuePort, BullModule],
})
export class QueueModule {}
