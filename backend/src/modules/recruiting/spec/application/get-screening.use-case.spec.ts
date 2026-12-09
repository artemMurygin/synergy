import { describe, expect, it } from 'vitest';
import { GetScreeningUseCase } from '../../application/get-screening.use-case';
import { type RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { ScreeningNotFoundError } from '../../domain/errors';
import { InMemoryScreeningRepository } from '../support/in-memory-ports';
import { type GuardStub, makeGuard, makeScreening } from '../support/screening-fixtures';

interface Ctx {
    screenings: InMemoryScreeningRepository;
    guard: GuardStub;
    useCase: GetScreeningUseCase;
}

function build(deny: Error | null = null): Ctx {
    const screenings = new InMemoryScreeningRepository();
    const guard = makeGuard(deny);
    const useCase = new GetScreeningUseCase(
        guard as unknown as RecruitingPermissionGuard,
        screenings,
    );
    return { screenings, guard, useCase };
}

describe('GetScreeningUseCase', () => {
    it('без номера возвращает последнюю задачу пользователя', async () => {
        const { screenings, useCase } = build();
        await screenings.insert(makeScreening({ id: 'a', number: 1 }));
        await screenings.insert(makeScreening({ id: 'b', number: 2 }));
        await screenings.insert(makeScreening({ id: 'c', number: 3, ownerId: 'other' }));

        const view = await useCase.execute({ userId: 'u1' });

        expect(view).toMatchObject({
            number: 2,
            title: 'Менеджеры ВЭД',
            status: 'queued',
            outcome: null,
            target: 30,
            maxViewed: 600,
            counters: { viewed: 0, evaluated: 0, matched: 0, written: 0 },
            sheetUrl: 'https://docs.google.com/spreadsheets/d/abc/edit#gid=7',
        });
    });

    it('по номеру возвращает свою задачу', async () => {
        const { screenings, useCase } = build();
        await screenings.insert(makeScreening({ id: 'a', number: 1 }));
        await screenings.insert(makeScreening({ id: 'b', number: 2 }));
        expect((await useCase.execute({ userId: 'u1', number: 1 })).number).toBe(1);
    });

    it('чужая задача даёт ScreeningNotFoundError', async () => {
        const { screenings, useCase } = build();
        await screenings.insert(makeScreening({ id: 'x', number: 5, ownerId: 'other' }));
        await expect(useCase.execute({ userId: 'u1', number: 5 })).rejects.toBeInstanceOf(
            ScreeningNotFoundError,
        );
    });

    it('у пользователя нет задач без номера -> ScreeningNotFoundError', async () => {
        const { useCase } = build();
        await expect(useCase.execute({ userId: 'u1' })).rejects.toBeInstanceOf(
            ScreeningNotFoundError,
        );
    });

    it('сначала проверяет право: без права данных не читает', async () => {
        const denied = new Error('denied');
        const { screenings, guard, useCase } = build(denied);
        await screenings.insert(makeScreening());
        await expect(useCase.execute({ userId: 'u1' })).rejects.toBe(denied);
        expect(guard.calls).toEqual(['u1']);
    });
});
