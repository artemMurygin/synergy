import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import type { DefaultJobOptions } from 'bullmq';
import { TRANSCRIPTION_CONFIG } from '../../../transcription.config';
import { MEETING_TRANSCRIPTION_QUEUE_NAME } from './meeting-transcription-queue.constants';

const BACKOFF_DELAY_MS = 30_000;
const COMPLETED_RETENTION_COUNT = 100;
const FAILED_RETENTION_COUNT = 500;

export function meetingTranscriptionJobOptions(): DefaultJobOptions {
    return {
        attempts: TRANSCRIPTION_CONFIG.base.attempts,
        backoff: { type: 'exponential', delay: BACKOFF_DELAY_MS },
        removeOnComplete: COMPLETED_RETENTION_COUNT,
        removeOnFail: FAILED_RETENTION_COUNT,
    };
}

// Подключение к Redis — в общем QueueRootModule; здесь только очередь расшифровки.
@Module({
    imports: [
        BullModule.registerQueueAsync({
            name: MEETING_TRANSCRIPTION_QUEUE_NAME,
            useFactory: () => ({
                defaultJobOptions: meetingTranscriptionJobOptions(),
            }),
        }),
    ],
    exports: [BullModule],
})
export class MeetingTranscriptionQueueModule {}
