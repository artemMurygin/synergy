import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
    type CallDetailQueueItem,
    CallDetailQueuePort,
} from '../../domain/ports/call-detail-queue.port';
import { VocalAiSettings } from '../config/vocal-ai-settings';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const JOB_ID_PREFIX = 'vocal-ai-call-detail';
/** Упавший job детализации хранится сутки: его jobId блокирует повторную постановку из sweep. */
const FAILED_JOB_RETENTION_SECONDS = 86_400;

@Injectable()
export class BullMqCallDetailQueue extends CallDetailQueuePort {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_CALL_DETAIL) private readonly queue: Queue,
        private readonly settings: VocalAiSettings,
    ) {
        super();
    }

    async enqueue(items: readonly CallDetailQueueItem[]): Promise<void> {
        if (items.length === 0) {
            return;
        }
        const { detailAttempts: attempts, detailBackoffMs: backoffMs } = this.settings;
        await this.queue.addBulk(
            items.map((item) => ({
                name: JOB_NAMES.FETCH_CALL_DETAIL,
                data: { callId: item.callId, projectId: item.projectId },
                opts: {
                    jobId: buildJobId(item),
                    attempts,
                    backoff: { type: 'exponential', delay: backoffMs },
                    // Завершённые и окончательно упавшие задачи не хранятся: иначе тот же jobId
                    // отбрасывался бы как дубликат и sweep не мог бы повторить упавший звонок.
                    removeOnComplete: true,
                    removeOnFail: { age: FAILED_JOB_RETENTION_SECONDS },
                },
            })),
        );
    }
}

/**
 * `vocal-ai-call-detail:{callId}:{epochMs|none}-{isTranscription}`. BullMQ rejects custom ids
 * with a colon count other than 2, so the version moment is encoded as epoch ms, not ISO.
 */
function buildJobId({ callId, version }: CallDetailQueueItem): string {
    const moment = version.rescoredAt ?? version.scoredAt;
    const momentKey = moment === null ? 'none' : String(moment.getTime());
    return `${JOB_ID_PREFIX}:${String(callId)}:${momentKey}-${String(version.isTranscription)}`;
}
