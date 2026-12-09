import { UnrecoverableError } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import type { RunScreeningStepUseCase } from '../../../application/run-screening-step.use-case';
import { TransientStepError } from '../../../domain/errors';
import {
    ScreeningStepProcessor,
    type ProcessableJob,
} from '../../../infrastructure/queue/screening-step.processor';
import {
    InMemoryClock,
    InMemoryResumeEvaluationRepository,
    InMemoryScreeningNotifier,
    InMemoryScreeningRepository,
} from '../../support/in-memory-ports';
import { makeScreening } from '../../support/screening-fixtures';

function job(attemptsMade: number, data: unknown = { screeningId: 's1' }): ProcessableJob {
    return { id: 's1-0', data, attemptsMade, opts: { attempts: 5 } };
}

function setup(run: (id: string) => Promise<string>): {
    processor: ScreeningStepProcessor;
    screenings: InMemoryScreeningRepository;
    notifier: InMemoryScreeningNotifier;
    calls: string[];
} {
    const screenings = new InMemoryScreeningRepository();
    const evaluations = new InMemoryResumeEvaluationRepository();
    const notifier = new InMemoryScreeningNotifier();
    const calls: string[] = [];
    const useCase = {
        execute: ({ screeningId }: { screeningId: string }) => {
            calls.push(screeningId);
            return run(screeningId);
        },
    } as unknown as RunScreeningStepUseCase;
    const processor = new ScreeningStepProcessor(
        useCase,
        screenings,
        evaluations,
        notifier,
        new InMemoryClock(),
        new PinoLogger({ pinoHttp: { level: 'silent' } }),
    );
    return { processor, screenings, notifier, calls };
}

describe('ScreeningStepProcessor', () => {
    it('выполняет шаг задачи из данных job', async () => {
        const { processor, calls } = setup(() => Promise.resolve('continued'));
        await processor.process(job(0));
        expect(calls).toEqual(['s1']);
    });

    it('TransientStepError до последней попытки пробрасывается для повтора с backoff', async () => {
        const { processor, screenings, notifier } = setup(() =>
            Promise.reject(new TransientStepError('429 LLM')),
        );
        await screenings.insert(makeScreening({ id: 's1' }));

        await expect(processor.process(job(3))).rejects.toBeInstanceOf(TransientStepError);

        expect((await screenings.findById('s1'))?.status).toBe('queued');
        expect(notifier.finishedCalls).toHaveLength(0);
    });

    it('на пятой попытке переводит задачу в failed/internal и шлёт итоговое сообщение', async () => {
        const { processor, screenings, notifier } = setup(() =>
            Promise.reject(new TransientStepError('5xx')),
        );
        await screenings.insert(makeScreening({ id: 's1' }));

        await expect(processor.process(job(4))).resolves.toBeUndefined();

        const screening = await screenings.findById('s1');
        expect(screening?.status).toBe('failed');
        expect(screening?.outcome).toEqual({ kind: 'failed', code: 'internal' });
        expect(notifier.finishedCalls).toHaveLength(1);
        expect(notifier.finishedCalls[0]?.screening.id).toBe('s1');
    });

    it('исчерпание попыток на уже завершённой задаче не меняет исход, итог переотправляется по dedupKey', async () => {
        const { processor, screenings, notifier } = setup(() =>
            Promise.reject(new TransientStepError('5xx')),
        );
        const screening = makeScreening({ id: 's1' });
        screening.fail('hh_daily_limit', new Date());
        await screenings.insert(screening);

        await processor.process(job(4));

        expect((await screenings.findById('s1'))?.outcome).toEqual({
            kind: 'failed',
            code: 'hh_daily_limit',
        });
        expect(notifier.finishedCalls).toHaveLength(1);
    });

    it('неожиданная ошибка тоже повторяется, а на последней попытке даёт failed/internal', async () => {
        const { processor, screenings } = setup(() => Promise.reject(new Error('db down')));
        await screenings.insert(makeScreening({ id: 's1' }));

        await expect(processor.process(job(1))).rejects.toThrow('db down');
        await processor.process(job(4));
        expect((await screenings.findById('s1'))?.status).toBe('failed');
    });

    it('некорректные данные job: UnrecoverableError без запуска шага', async () => {
        const { processor, calls } = setup(() => Promise.resolve('continued'));
        await expect(processor.process(job(0, { nope: 1 }))).rejects.toBeInstanceOf(
            UnrecoverableError,
        );
        expect(calls).toHaveLength(0);
    });
});
