import { describe, expect, it } from 'vitest';
import { ActiveScreeningExistsError, RecruitingAccessDeniedError } from '../../application/errors';
import { type ScreeningPlanLimits } from '../../domain/screening-plan';
import { RecruitingPermissionGuard } from '../../application/recruiting-permission-guard';
import { StartScreeningUseCase } from '../../application/start-screening.use-case';
import { InvalidScreeningPlanError } from '../../domain/errors';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { type ScreeningPlanInput } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';
import {
    InMemoryClock,
    InMemoryHhAccessToken,
    InMemoryRecruitingAccess,
    InMemoryScreeningQueue,
    InMemoryScreeningRepository,
} from '../support/in-memory-ports';

function planInput(over: Partial<ScreeningPlanInput> = {}): ScreeningPlanInput {
    return {
        title: 'Менеджеры ВЭД',
        search: SearchParams.create({ text: 'ВЭД' }),
        criteria: ScreeningCriteria.create({ mustHave: ['ВЭД'] }),
        target: 30,
        sheet: SheetTarget.create({
            spreadsheetId: 'abc',
            sheetId: 0,
            sheetTitle: 'Лист1',
            linkColumn: 'A',
            summaryColumn: 'B',
            createHeaders: true,
        }),
        ...over,
    };
}

function setup(limits?: ScreeningPlanLimits): {
    access: InMemoryRecruitingAccess;
    screenings: InMemoryScreeningRepository;
    queue: InMemoryScreeningQueue;
    useCase: StartScreeningUseCase;
} {
    const access = new InMemoryRecruitingAccess();
    access.allowed.add('u1');
    const screenings = new InMemoryScreeningRepository();
    const queue = new InMemoryScreeningQueue();
    const useCase = new StartScreeningUseCase(
        new RecruitingPermissionGuard(access, new InMemoryHhAccessToken()),
        screenings,
        queue,
        new InMemoryClock(),
        limits,
    );
    return { access, screenings, queue, useCase };
}

describe('StartScreeningUseCase', () => {
    it('создаёт задачу queued с номером и sessionId и ставит первый шаг', async () => {
        const { screenings, queue, useCase } = setup();
        const result = await useCase.execute({
            userId: 'u1',
            sessionId: 'chat-1',
            plan: planInput(),
        });
        expect(result.number).toBe(1);
        const saved = await screenings.findById(result.screeningId);
        expect(saved).toMatchObject({
            status: 'queued',
            ownerId: 'u1',
            sessionId: 'chat-1',
            number: 1,
        });
        expect(queue.steps).toEqual([
            { screeningId: result.screeningId, delayMs: undefined, continuation: false },
        ]);
    });

    it('следующая задача получает следующий номер после завершения предыдущей', async () => {
        const { screenings, useCase } = setup();
        const first = await useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput() });
        const saved = await screenings.findById(first.screeningId);
        saved?.requestCancel(new Date());
        const second = await useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput() });
        expect(second.number).toBe(2);
    });

    it('при активной задаче бросает ActiveScreeningExistsError с номером', async () => {
        const { screenings, queue, useCase } = setup();
        const first = await useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput() });
        const error = await useCase
            .execute({ userId: 'u1', sessionId: 'c', plan: planInput() })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ActiveScreeningExistsError);
        expect((error as ActiveScreeningExistsError).number).toBe(first.number);
        expect(screenings.items.size).toBe(1);
        expect(queue.steps).toHaveLength(1);
    });

    it('невалидный план не создаёт задачу', async () => {
        const { screenings, queue, useCase } = setup();
        await expect(
            useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput({ target: 201 }) }),
        ).rejects.toBeInstanceOf(InvalidScreeningPlanError);
        expect(screenings.items.size).toBe(0);
        expect(queue.steps).toHaveLength(0);
    });

    it('без права ничего не создаётся', async () => {
        const { access, screenings, queue, useCase } = setup();
        access.allowed.clear();
        await expect(
            useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput() }),
        ).rejects.toBeInstanceOf(RecruitingAccessDeniedError);
        expect(screenings.items.size).toBe(0);
        expect(queue.steps).toHaveLength(0);
    });

    it('пределы плана берутся из конфига', async () => {
        const { screenings, useCase } = setup({
            targetMax: 500,
            maxViewedCap: 5000,
            defaultViewedPerTarget: 10,
        });
        await useCase.execute({ userId: 'u1', sessionId: 'c', plan: planInput({ target: 300 }) });
        expect([...screenings.items.values()][0]?.plan.maxViewed).toBe(3000);
    });
});
