import { describe, expect, it } from 'vitest';
import { ScreeningAlreadyFinishedError } from '../../domain/errors';
import { Screening } from '../../domain/screening';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { ScreeningPlan } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';

const NOW = new Date('2026-12-09T10:00:00Z');
const LATER = new Date('2026-12-09T11:00:00Z');

function plan(target = 30, maxViewed?: number): ScreeningPlan {
    return ScreeningPlan.create({
        title: 'Менеджеры ВЭД',
        search: SearchParams.create({ text: 'ВЭД' }),
        criteria: ScreeningCriteria.create({ mustHave: ['ВЭД'] }),
        target,
        maxViewed,
        sheet: SheetTarget.create({
            spreadsheetId: 'abc',
            sheetId: 0,
            sheetTitle: 'Лист1',
            linkColumn: 'A',
            summaryColumn: 'B',
            createHeaders: true,
        }),
    });
}

function queued(target = 30, maxViewed?: number): Screening {
    return Screening.create({
        id: 's1',
        number: 42,
        ownerId: 'u1',
        sessionId: 'c1',
        plan: plan(target, maxViewed),
        now: NOW,
    });
}

function running(target = 30, maxViewed?: number): Screening {
    const screening = queued(target, maxViewed);
    screening.start(NOW);
    return screening;
}

const page = (
    over: Partial<Parameters<Screening['recordPage']>[0]> = {},
): Parameters<Screening['recordPage']>[0] => ({
    viewed: 0,
    evaluated: 0,
    matched: 0,
    written: 0,
    pageWasEmpty: false,
    ...over,
});

describe('Screening lifecycle', () => {
    it('create gives queued with zero counters and cursor at page 0', () => {
        const s = queued();
        expect(s.status).toBe('queued');
        expect(s.outcome).toBeNull();
        expect(s.counters.viewed).toBe(0);
        expect(s.cursor.nextPage).toBe(0);
        expect(s.startedAt).toBeNull();
    });

    it('start moves queued to running and is idempotent for running', () => {
        const s = queued();
        s.start(NOW);
        s.start(LATER);
        expect(s.status).toBe('running');
        expect(s.startedAt).toEqual(NOW);
    });

    it('finish completed records reason and finishedAt', () => {
        const s = running();
        s.finish({ kind: 'completed', reason: 'exhausted' }, LATER);
        expect(s.status).toBe('completed');
        expect(s.outcome).toEqual({ kind: 'completed', reason: 'exhausted' });
        expect(s.finishedAt).toEqual(LATER);
    });

    it('fail records code', () => {
        const s = running();
        s.fail('hh_auth_lost', LATER);
        expect(s.status).toBe('failed');
        expect(s.outcome).toEqual({ kind: 'failed', code: 'hh_auth_lost' });
    });

    it('fail is allowed from queued', () => {
        const s = queued();
        s.fail('internal', LATER);
        expect(s.status).toBe('failed');
    });

    it('final status does not change; repeat throws domain error', () => {
        const s = running();
        s.finish({ kind: 'completed', reason: 'target_reached' }, LATER);
        expect(() => {
            s.finish({ kind: 'completed', reason: 'exhausted' }, LATER);
        }).toThrow(ScreeningAlreadyFinishedError);
        expect(() => {
            s.fail('internal', LATER);
        }).toThrow(ScreeningAlreadyFinishedError);
        expect(() => {
            s.start(LATER);
        }).toThrow(ScreeningAlreadyFinishedError);
        expect(s.outcome).toEqual({ kind: 'completed', reason: 'target_reached' });
    });
});

describe('Screening.recordPage', () => {
    it('moves cursor and counters', () => {
        const s = running();
        s.recordPage(page({ viewed: 90, evaluated: 90, matched: 12, written: 12 }));
        s.recordPage(page({ viewed: 100, evaluated: 100, matched: 5, written: 5 }));
        expect(s.counters).toMatchObject({ viewed: 190, evaluated: 190, matched: 17, written: 17 });
        expect(s.cursor.nextPage).toBe(2);
    });

    it('rejects written > matched', () => {
        const s = running();
        expect(() => {
            s.recordPage(page({ viewed: 10, evaluated: 10, matched: 1, written: 2 }));
        }).toThrow();
    });

    it('rejects matched > evaluated', () => {
        const s = running();
        expect(() => {
            s.recordPage(page({ viewed: 10, evaluated: 1, matched: 2 }));
        }).toThrow();
    });

    it('rejects exceeding target or maxViewed', () => {
        const s = running(2, 50);
        expect(() => {
            s.recordPage(page({ viewed: 10, evaluated: 10, matched: 3, written: 3 }));
        }).toThrow();
        expect(() => {
            s.recordPage(page({ viewed: 51, evaluated: 51 }));
        }).toThrow();
    });

    it('does not count duplicates: evaluated may stay below page size', () => {
        const s = running();
        s.recordPage(page({ viewed: 0, evaluated: 0 }));
        expect(s.counters.viewed).toBe(0);
        expect(s.cursor.nextPage).toBe(1);
    });
});

describe('Screening.recordEvaluation', () => {
    it('adds evaluation counters without moving the cursor or written', () => {
        const s = running();
        s.recordEvaluation({ viewed: 10, evaluated: 10, matched: 3 });
        expect(s.counters).toMatchObject({ viewed: 10, evaluated: 10, matched: 3, written: 0 });
        expect(s.cursor.nextPage).toBe(0);
    });

    it('rejects viewed over maxViewed and a screening that is not running', () => {
        expect(() => {
            running(30, 50).recordEvaluation({ viewed: 51, evaluated: 51, matched: 0 });
        }).toThrow();
        expect(() => {
            queued().recordEvaluation({ viewed: 1, evaluated: 1, matched: 0 });
        }).toThrow();
    });
});

describe('Screening.nextAfterPage', () => {
    it('continues when nothing is reached', () => {
        const s = running(30, 600);
        s.recordPage(page({ viewed: 100, evaluated: 100, matched: 4, written: 4 }));
        expect(s.nextAfterPage()).toBe('continue');
    });

    it('target_reached when written >= target', () => {
        const s = running(3);
        s.recordPage(page({ viewed: 10, evaluated: 10, matched: 3, written: 3 }));
        expect(s.nextAfterPage()).toEqual({ kind: 'completed', reason: 'target_reached' });
    });

    it('limit_reached when viewed >= maxViewed', () => {
        const s = running(30, 100);
        s.recordPage(page({ viewed: 100, evaluated: 100, matched: 1, written: 1 }));
        expect(s.nextAfterPage()).toEqual({ kind: 'completed', reason: 'limit_reached' });
    });

    it('exhausted on empty page', () => {
        const s = running();
        s.recordPage(page({ pageWasEmpty: true }));
        expect(s.nextAfterPage()).toEqual({ kind: 'completed', reason: 'exhausted' });
    });

    it('exhausted at depth 2000', () => {
        const s = running(200, 2000);
        for (let i = 0; i < 20; i++) s.recordPage(page());
        expect(s.nextAfterPage()).toEqual({ kind: 'completed', reason: 'exhausted' });
    });

    it('priority: cancel over target_reached over limit_reached over exhausted', () => {
        const all = (): Screening => {
            const s = running(3, 10);
            s.recordPage(
                page({ viewed: 10, evaluated: 10, matched: 3, written: 3, pageWasEmpty: true }),
            );
            return s;
        };
        const s1 = all();
        expect(s1.nextAfterPage()).toEqual({ kind: 'completed', reason: 'target_reached' });

        const s2 = running(30, 10);
        s2.recordPage(page({ viewed: 10, evaluated: 10, pageWasEmpty: true }));
        expect(s2.nextAfterPage()).toEqual({ kind: 'completed', reason: 'limit_reached' });

        const s3 = all();
        s3.requestCancel(NOW);
        expect(s3.nextAfterPage()).toEqual({ kind: 'cancelled' });
    });
});

describe('Screening remaining', () => {
    it('remainingToWrite and remainingToView', () => {
        const s = running(30, 600);
        s.recordPage(page({ viewed: 100, evaluated: 100, matched: 4, written: 4 }));
        expect(s.remainingToWrite).toBe(26);
        expect(s.remainingToView).toBe(500);
    });
});

describe('Screening.requestCancel', () => {
    it('queued is cancelled immediately', () => {
        const s = queued();
        expect(s.requestCancel(LATER)).toBe('cancelled_now');
        expect(s.status).toBe('cancelled');
        expect(s.outcome).toEqual({ kind: 'cancelled' });
        expect(s.finishedAt).toEqual(LATER);
    });

    it('running stays running and sets flag', () => {
        const s = running();
        expect(s.requestCancel(LATER)).toBe('after_step');
        expect(s.status).toBe('running');
        expect(s.cancelRequested).toBe(true);
        s.finish({ kind: 'cancelled' }, LATER);
        expect(s.status).toBe('cancelled');
    });

    it.each(['completed', 'failed', 'cancelled'] as const)(
        'final %s task throws ScreeningAlreadyFinishedError and is unchanged',
        (status) => {
            const s = running();
            if (status === 'completed') s.finish({ kind: 'completed', reason: 'exhausted' }, NOW);
            if (status === 'failed') s.fail('internal', NOW);
            if (status === 'cancelled') s.finish({ kind: 'cancelled' }, NOW);
            expect(() => s.requestCancel(LATER)).toThrow(ScreeningAlreadyFinishedError);
            expect(s.status).toBe(status);
            expect(s.finishedAt).toEqual(NOW);
        },
    );
});
