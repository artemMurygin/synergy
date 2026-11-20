import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../../shared/config/env.schema';
import { CallDetailVersion } from '../../domain/value-objects/call-detail-version.value-object';
import { BullMqCallDetailQueue } from './bullmq-call-detail-queue';
import { JOB_NAMES } from './queue.constants';

function createQueue(): {
    queue: BullMqCallDetailQueue;
    addBulk: ReturnType<typeof vi.fn>;
} {
    const values: Record<string, unknown> = {
        VOCAL_AI_DETAIL_ATTEMPTS: 6,
        VOCAL_AI_DETAIL_BACKOFF_MS: 3000,
    };
    const addBulk = vi.fn().mockResolvedValue([]);
    const config = { get: vi.fn((key: string) => values[key]) } as unknown as ConfigService<
        Env,
        true
    >;
    return { queue: new BullMqCallDetailQueue({ addBulk } as unknown as Queue, config), addBulk };
}

const scoredAt = new Date('2026-05-01T10:00:00.000Z');
const rescoredAt = new Date('2026-05-02T11:30:00.000Z');

describe('BullMqCallDetailQueue', () => {
    it('adds all items in one bulk call with jobId by call and version', async () => {
        const { queue, addBulk } = createQueue();

        await queue.enqueue([
            {
                callId: 11,
                projectId: 'p1',
                version: new CallDetailVersion({
                    scoredAt,
                    rescoredAt: null,
                    isTranscription: true,
                }),
            },
            {
                callId: 12,
                projectId: 'p1',
                version: new CallDetailVersion({ scoredAt, rescoredAt, isTranscription: false }),
            },
            {
                callId: 13,
                projectId: 'p2',
                version: new CallDetailVersion({
                    scoredAt: null,
                    rescoredAt: null,
                    isTranscription: false,
                }),
            },
        ]);

        expect(addBulk).toHaveBeenCalledTimes(1);
        const jobs = addBulk.mock.calls[0]?.[0] as {
            name: string;
            data: unknown;
            opts: { jobId: string };
        }[];
        expect(jobs.map((job) => job.opts.jobId)).toEqual([
            `vocal-ai-call-detail:11:${String(scoredAt.getTime())}-true`,
            `vocal-ai-call-detail:12:${String(rescoredAt.getTime())}-false`,
            'vocal-ai-call-detail:13:none-false',
        ]);
        for (const job of jobs) {
            // BullMQ rejects custom ids with a colon count other than 2
            expect(job.opts.jobId.split(':')).toHaveLength(3);
            expect(job.name).toBe(JOB_NAMES.FETCH_CALL_DETAIL);
        }
        expect(jobs.map((job) => job.data)).toEqual([
            { callId: 11, projectId: 'p1' },
            { callId: 12, projectId: 'p1' },
            { callId: 13, projectId: 'p2' },
        ]);
    });

    it('sets attempts and exponential backoff from config on each job', async () => {
        const { queue, addBulk } = createQueue();

        await queue.enqueue([
            {
                callId: 1,
                projectId: 'p1',
                version: new CallDetailVersion({
                    scoredAt,
                    rescoredAt: null,
                    isTranscription: true,
                }),
            },
        ]);

        const jobs = addBulk.mock.calls[0]?.[0] as { opts: Record<string, unknown> }[];
        expect(jobs[0]?.opts).toMatchObject({
            attempts: 6,
            backoff: { type: 'exponential', delay: 3000 },
        });
    });

    it('removes finished and failed jobs so the same jobId can be enqueued again', async () => {
        const { queue, addBulk } = createQueue();

        await queue.enqueue([
            {
                callId: 1,
                projectId: 'p1',
                version: new CallDetailVersion({
                    scoredAt,
                    rescoredAt: null,
                    isTranscription: true,
                }),
            },
        ]);

        const jobs = addBulk.mock.calls[0]?.[0] as { opts: Record<string, unknown> }[];
        expect(jobs[0]?.opts).toMatchObject({
            removeOnComplete: true,
            removeOnFail: { age: 86_400 },
        });
    });

    it('does nothing for an empty list', async () => {
        const { queue, addBulk } = createQueue();

        await queue.enqueue([]);

        expect(addBulk).not.toHaveBeenCalled();
    });
});
