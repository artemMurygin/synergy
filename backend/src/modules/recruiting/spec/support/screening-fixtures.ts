import { Screening } from '../../domain/screening';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { ScreeningPlan } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';

export function makeScreening(
    over: { id?: string; number?: number; ownerId?: string; target?: number } = {},
): Screening {
    return Screening.create({
        id: over.id ?? 's1',
        number: over.number ?? 42,
        ownerId: over.ownerId ?? 'u1',
        sessionId: 'c1',
        plan: ScreeningPlan.create({
            title: 'Менеджеры ВЭД',
            search: SearchParams.create({ text: 'ВЭД' }),
            criteria: ScreeningCriteria.create({ mustHave: ['ВЭД'] }),
            target: over.target ?? 30,
            sheet: SheetTarget.create({
                spreadsheetId: 'abc',
                sheetId: 7,
                sheetTitle: 'Лист1',
                linkColumn: 'A',
                summaryColumn: 'B',
                createHeaders: false,
            }),
        }),
        now: new Date('2026-12-09T10:00:00Z'),
    });
}

/** Заглушка гарда: право читается из набора, при отказе бросает ошибку. */
export interface GuardStub {
    calls: string[];
    ensureCanScreen: (userId: string) => Promise<void>;
}

export function makeGuard(deny: Error | null = null): GuardStub {
    const calls: string[] = [];
    return {
        calls,
        ensureCanScreen: (userId: string): Promise<void> => {
            calls.push(userId);
            return deny ? Promise.reject(deny) : Promise.resolve();
        },
    };
}
