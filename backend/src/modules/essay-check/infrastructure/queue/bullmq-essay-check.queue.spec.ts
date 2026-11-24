import type { JobsOptions, Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { RequestContext } from '../../../../shared/context/request-context';
import { BullmqEssayCheckQueue } from './bullmq-essay-check.queue';

describe('BullmqEssayCheckQueue', () => {
    it('adds a check-essay job with 2 attempts and a 5 s backoff', async () => {
        const add = vi
            .fn<(name: string, data: unknown, opts: JobsOptions) => Promise<unknown>>()
            .mockResolvedValue({});
        const queue = new BullmqEssayCheckQueue({ add } as unknown as Queue);

        await queue.enqueue('check-1');

        expect(add).toHaveBeenCalledTimes(1);
        const [name, data, opts] = add.mock.calls[0];
        expect(name).toBe('check-essay');
        expect(data).toEqual({ checkId: 'check-1' });
        expect(opts.attempts).toBe(2);
        expect(opts.backoff).toEqual({ type: 'fixed', delay: 5000 });
        expect(opts.jobId).toBe('check-1');
    });

    it('carries the request context in the job payload', async () => {
        const add = vi.fn().mockResolvedValue({});
        const queue = new BullmqEssayCheckQueue({ add } as unknown as Queue);
        const ids = { requestId: 'r1', correlationId: 'abc' };
        await RequestContext.run(ids, () => queue.enqueue('check-1'));
        expect(add.mock.calls[0][1]).toEqual({ checkId: 'check-1', requestIds: ids });
    });

    it('propagates a queue failure', async () => {
        const add = vi.fn().mockRejectedValue(new Error('redis down'));
        const queue = new BullmqEssayCheckQueue({ add } as unknown as Queue);
        await expect(queue.enqueue('x')).rejects.toThrow('redis down');
    });
});
