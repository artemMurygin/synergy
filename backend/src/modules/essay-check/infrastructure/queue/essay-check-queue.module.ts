import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ESSAY_CHECK_QUEUE_NAME } from './essay-check-queue.constants';

// The Redis connection is in the shared QueueRootModule; this registers only the essay-check queue.
@Module({
    imports: [BullModule.registerQueue({ name: ESSAY_CHECK_QUEUE_NAME })],
    exports: [BullModule],
})
export class EssayCheckQueueModule {}
