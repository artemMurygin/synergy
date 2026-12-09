import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { ScreeningRecoveryOnBoot } from '../../../infrastructure/queue/screening-recovery.on-boot';
import { InMemoryScreeningQueue, InMemoryScreeningRepository } from '../../support/in-memory-ports';
import { makeScreening } from '../../support/screening-fixtures';

const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });

describe('ScreeningRecoveryOnBoot', () => {
    it('ставит шаг для queued и running, пропуская завершённые', async () => {
        const screenings = new InMemoryScreeningRepository();
        const queue = new InMemoryScreeningQueue();
        const queued = makeScreening({ id: 'q', ownerId: 'u1' });
        const running = makeScreening({ id: 'r', ownerId: 'u2' });
        running.start(new Date());
        const failed = makeScreening({ id: 'f', ownerId: 'u3' });
        failed.fail('internal', new Date());
        for (const item of [queued, running, failed]) await screenings.insert(item);

        await new ScreeningRecoveryOnBoot(screenings, queue, logger).onApplicationBootstrap();

        expect(queue.steps.map((step) => step.screeningId).sort()).toEqual(['q', 'r']);
    });

    it('сбой постановки одной задачи не мешает остальным', async () => {
        const screenings = new InMemoryScreeningRepository();
        const queue = new InMemoryScreeningQueue();
        for (const id of ['a', 'b']) {
            await screenings.insert(makeScreening({ id, ownerId: `u-${id}` }));
        }
        const original = queue.enqueueStep.bind(queue);
        queue.enqueueStep = (id, delay) =>
            id === 'a' ? Promise.reject(new Error('redis down')) : original(id, delay);

        await new ScreeningRecoveryOnBoot(screenings, queue, logger).onApplicationBootstrap();

        expect(queue.steps.map((step) => step.screeningId)).toEqual(['b']);
    });

    it('без активных задач ничего не ставит', async () => {
        const queue = new InMemoryScreeningQueue();
        await new ScreeningRecoveryOnBoot(
            new InMemoryScreeningRepository(),
            queue,
            logger,
        ).onApplicationBootstrap();
        expect(queue.steps).toHaveLength(0);
    });
});
