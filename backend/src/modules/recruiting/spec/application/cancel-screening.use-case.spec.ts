import { describe, expect, it } from 'vitest';
import { CancelScreeningUseCase } from '../../application/cancel-screening.use-case';
import { Screening } from '../../domain/screening';
import { type RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { ScreeningAlreadyFinishedError, ScreeningNotFoundError } from '../../domain/errors';
import {
    InMemoryClock,
    InMemoryResumeEvaluationRepository,
    InMemoryScreeningNotifier,
    InMemoryScreeningRepository,
} from '../support/in-memory-ports';
import { type GuardStub, makeGuard, makeScreening } from '../support/screening-fixtures';

interface Ctx {
    screenings: InMemoryScreeningRepository;
    notifier: InMemoryScreeningNotifier;
    guard: GuardStub;
    useCase: CancelScreeningUseCase;
}

function build(deny: Error | null = null): Ctx {
    const screenings = new InMemoryScreeningRepository();
    const evaluations = new InMemoryResumeEvaluationRepository();
    const notifier = new InMemoryScreeningNotifier();
    const guard = makeGuard(deny);
    const useCase = new CancelScreeningUseCase(
        guard as unknown as RecruitingPermissionGuard,
        screenings,
        evaluations,
        notifier,
        new InMemoryClock(),
    );
    return { screenings, notifier, guard, useCase };
}

describe('CancelScreeningUseCase', () => {
    it('queued отменяется сразу с итоговым сообщением', async () => {
        const { screenings, notifier, useCase } = build();
        const screening = makeScreening();
        await screenings.insert(screening);

        const view = await useCase.execute({ userId: 'u1', number: 42 });

        expect(view.status).toBe('cancelled');
        expect(screening.status).toBe('cancelled');
        expect(notifier.finishedCalls).toHaveLength(1);
        expect(notifier.finishedCalls[0]?.screening.id).toBe('s1');
    });

    it('running получает флаг отмены без итогового сообщения', async () => {
        const { screenings, notifier, useCase } = build();
        const screening = makeScreening();
        screening.start(new Date());
        await screenings.insert(screening);

        const view = await useCase.execute({ userId: 'u1' });

        expect(view.status).toBe('running');
        expect(screening.cancelRequested).toBe(true);
        expect(notifier.finishedCalls).toHaveLength(0);
    });

    it('конечная задача -> ScreeningAlreadyFinishedError', async () => {
        const { screenings, useCase } = build();
        const screening = makeScreening();
        screening.requestCancel(new Date());
        await screenings.insert(screening);
        await expect(useCase.execute({ userId: 'u1', number: 42 })).rejects.toBeInstanceOf(
            ScreeningAlreadyFinishedError,
        );
    });

    it('чужая задача -> ScreeningNotFoundError', async () => {
        const { screenings, useCase } = build();
        await screenings.insert(makeScreening({ ownerId: 'other' }));
        await expect(useCase.execute({ userId: 'u1', number: 42 })).rejects.toBeInstanceOf(
            ScreeningNotFoundError,
        );
    });

    it('сначала проверяет право: задача не меняется', async () => {
        const denied = new Error('denied');
        const { screenings, guard, useCase } = build(denied);
        const screening = makeScreening();
        await screenings.insert(screening);
        await expect(useCase.execute({ userId: 'u1' })).rejects.toBe(denied);
        expect(guard.calls).toEqual(['u1']);
        expect(screening.status).toBe('queued');
    });

    it('воркер успел запустить queued-задачу: отмена применяется флагом, итог не отправляется', async () => {
        const { screenings, notifier, useCase } = build();
        const screening = makeScreening();
        await screenings.insert(screening);
        // Между чтением и записью воркер переводит задачу в running.
        const original = screenings.saveCancelledFromQueued.bind(screenings);
        screenings.saveCancelledFromQueued = (candidate) => {
            screening.start(new Date());
            return original(candidate);
        };
        const stored = screenings.items.get('s1');
        screenings.findOwnedByNumber = (number, ownerId) =>
            Promise.resolve(
                stored?.number === number && stored.ownerId === ownerId ? snapshot(stored) : null,
            );

        const view = await useCase.execute({ userId: 'u1', number: 42 });

        expect(view.status).toBe('running');
        expect(screening.cancelRequested).toBe(true);
        expect(notifier.finishedCalls).toHaveLength(0);
    });
});

function snapshot(screening: Screening): Screening {
    return Screening.restore({
        id: screening.id,
        number: screening.number,
        ownerId: screening.ownerId,
        sessionId: screening.sessionId,
        plan: screening.plan,
        status: screening.status,
        outcome: screening.outcome,
        counters: screening.counters,
        cursor: screening.cursor,
        cancelRequested: screening.cancelRequested,
        createdAt: screening.createdAt,
        startedAt: screening.startedAt,
        finishedAt: screening.finishedAt,
    });
}
