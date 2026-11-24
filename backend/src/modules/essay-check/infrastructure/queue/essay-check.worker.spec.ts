import type { Job } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { recordingLogger } from '../../../transcription/application/test-doubles';
import { RequestContext } from '../../../../shared/context/request-context';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import { ESSAY_CHECK_CONFIG } from '../../essay-check.config';
import { EssayCheckWorker } from './essay-check.worker';
import { EssayCheckMaintenance } from './essay-check-maintenance';

const job = (data: unknown, attemptsMade: number, attempts = 2): Job =>
    ({ id: 'j1', name: 'check-essay', data, attemptsMade, opts: { attempts } }) as unknown as Job;

describe('EssayCheckWorker', () => {
    const make = (
        execute = vi.fn().mockResolvedValue(undefined),
    ): { worker: EssayCheckWorker; execute: typeof execute; purge: ReturnType<typeof vi.fn> } => {
        const purge = vi.fn().mockResolvedValue({ deleted: 0, markedFailed: 0 });
        const worker = new EssayCheckWorker(
            { execute },
            { purge } as unknown as EssayCheckMaintenance,
            recordingLogger().logger,
        );
        return { worker, execute, purge };
    };

    it('is a GracefulWorkerHost', () => {
        expect(make().worker).toBeInstanceOf(GracefulWorkerHost);
    });

    it('runs the use case with isLastAttempt=false on the first attempt', async () => {
        const { worker, execute } = make();
        await worker.process(job({ checkId: 'c1' }, 0));
        expect(execute).toHaveBeenCalledWith({ checkId: 'c1', isLastAttempt: false });
    });

    it('passes isLastAttempt=true on the last attempt', async () => {
        const { worker, execute } = make();
        await worker.process(job({ checkId: 'c1' }, 1));
        expect(execute).toHaveBeenCalledWith({ checkId: 'c1', isLastAttempt: true });
    });

    it('rethrows the use case error so BullMQ retries', async () => {
        const { worker } = make(vi.fn().mockRejectedValue(new Error('llm failed')));
        await expect(worker.process(job({ checkId: 'c1' }, 0))).rejects.toThrow('llm failed');
    });

    it('restores the request context from the payload while running the use case', async () => {
        const seen: unknown[] = [];
        const { worker } = make(
            vi.fn().mockImplementation(() => {
                seen.push(RequestContext.getIds());
                return Promise.resolve();
            }),
        );
        const ids = { requestId: 'r1', correlationId: 'abc' };
        await worker.process(job({ checkId: 'c1', requestIds: ids }, 0));
        expect(seen).toEqual([ids]);
    });

    it('rejects an invalid payload without calling the use case', async () => {
        const { worker, execute } = make();
        await expect(worker.process(job({}, 0))).rejects.toThrow();
        expect(execute).not.toHaveBeenCalled();
    });

    it('routes the purge-essay-checks job to maintenance, not to the check use case', async () => {
        const { worker, execute, purge } = make();
        await worker.process({ id: 'p', name: 'purge-essay-checks', data: {} } as Job);
        expect(purge).toHaveBeenCalledTimes(1);
        expect(execute).not.toHaveBeenCalled();
    });

    it('passes the concurrency of the module config statically to @Processor', () => {
        const options = Reflect.getMetadata('bullmq:worker_metadata', EssayCheckWorker) as {
            concurrency?: number;
        };
        expect(options.concurrency).toBe(ESSAY_CHECK_CONFIG.base.concurrency);
        expect(options.concurrency).toBe(4);
    });
});

describe('EssayCheckMaintenance', () => {
    it('registers the purge-essay-checks cron in Moscow time', async () => {
        const upsertJobScheduler = vi
            .fn<(id: string, repeat: unknown, template: { name: string }) => Promise<void>>()
            .mockResolvedValue(undefined);
        const m = new EssayCheckMaintenance(
            { upsertJobScheduler } as never,
            { execute: vi.fn() },
            recordingLogger().logger,
        );
        await m.onApplicationBootstrap();
        const [id, repeat, template] = upsertJobScheduler.mock.calls[0];
        expect(id).toBe('purge-essay-checks');
        expect(repeat).toEqual({ pattern: '30 3 * * *', tz: 'Europe/Moscow' });
        expect(template.name).toBe('purge-essay-checks');
    });

    it('calls PurgeEssayChecksUseCase on the purge job', async () => {
        const execute = vi
            .fn<(input: { now: Date }) => Promise<{ deleted: number; markedFailed: number }>>()
            .mockResolvedValue({ deleted: 2, markedFailed: 1 });
        const m = new EssayCheckMaintenance(
            { upsertJobScheduler: vi.fn() } as never,
            { execute },
            recordingLogger().logger,
        );
        const result = await m.purge();
        expect(execute).toHaveBeenCalledTimes(1);
        expect(execute.mock.calls[0][0].now).toBeInstanceOf(Date);
        expect(result).toEqual({ deleted: 2, markedFailed: 1 });
    });
});
