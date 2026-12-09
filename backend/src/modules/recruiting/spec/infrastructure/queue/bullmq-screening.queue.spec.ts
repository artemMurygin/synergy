import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { BullmqScreeningQueue } from '../../../infrastructure/queue/bullmq-screening.queue';
import { InMemoryScreeningRepository } from '../../support/in-memory-ports';
import { makeScreening } from '../../support/screening-fixtures';

describe('BullmqScreeningQueue', () => {
    it('ставит шаг с jobId по задаче и странице курсора', async () => {
        const add = vi.fn().mockResolvedValue(undefined);
        const screenings = new InMemoryScreeningRepository();
        const screening = makeScreening({ id: 's1' });
        screening.start(new Date());
        screening.recordPage({
            viewed: 100,
            evaluated: 100,
            matched: 0,
            written: 0,
            pageWasEmpty: false,
        });
        await screenings.insert(screening);

        await new BullmqScreeningQueue({ add } as unknown as Queue, screenings).enqueueStep('s1');

        expect(add).toHaveBeenCalledTimes(1);
        const [, data, opts] = add.mock.calls[0] as [
            string,
            unknown,
            { jobId: string; delay?: number },
        ];
        expect(data).toMatchObject({ screeningId: 's1' });
        expect(opts.jobId).toBe('s1-1');
        expect(opts.delay).toBeUndefined();
    });

    it('передаёт задержку', async () => {
        const add = vi.fn().mockResolvedValue(undefined);
        const screenings = new InMemoryScreeningRepository();
        await screenings.insert(makeScreening({ id: 's1' }));
        await new BullmqScreeningQueue({ add } as unknown as Queue, screenings).enqueueStep(
            's1',
            5000,
        );
        expect(add.mock.calls[0]?.[2]).toMatchObject({ jobId: 's1-0', delay: 5000 });
    });

    it('неизвестная задача: ничего не ставит', async () => {
        const add = vi.fn();
        await new BullmqScreeningQueue(
            { add } as unknown as Queue,
            new InMemoryScreeningRepository(),
        ).enqueueStep('x');
        expect(add).not.toHaveBeenCalled();
    });

    it('продолжение задачи ставится lifo, первый шаг - нет', async () => {
        const add = vi.fn().mockResolvedValue(undefined);
        const screenings = new InMemoryScreeningRepository();
        await screenings.insert(makeScreening({ id: 's1' }));
        const queue = new BullmqScreeningQueue({ add } as unknown as Queue, screenings);

        await queue.enqueueStep('s1');
        await queue.enqueueStep('s1', undefined, { continuation: true });

        expect(add.mock.calls[0]?.[2]).not.toHaveProperty('lifo');
        expect(add.mock.calls[1]?.[2]).toMatchObject({ lifo: true });
    });

    it('попытки и backoff берутся из настроек', async () => {
        const add = vi.fn().mockResolvedValue(undefined);
        const screenings = new InMemoryScreeningRepository();
        await screenings.insert(makeScreening({ id: 's1' }));
        await new BullmqScreeningQueue({ add } as unknown as Queue, screenings, {
            stepAttempts: 9,
            stepBackoffMs: 1234,
        }).enqueueStep('s1');
        expect(add.mock.calls[0]?.[2]).toMatchObject({
            attempts: 9,
            backoff: { type: 'exponential', delay: 1234 },
        });
    });
});
