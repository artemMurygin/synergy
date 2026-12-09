import { describe, expect, it } from 'vitest';
import { InvalidScreeningPlanError } from '../../domain/errors';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { ScreeningPlan, type ScreeningPlanInput } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';

function input(overrides: Partial<ScreeningPlanInput> = {}): ScreeningPlanInput {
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
        ...overrides,
    };
}

function violationsOf(overrides: Partial<ScreeningPlanInput>): string[] {
    try {
        ScreeningPlan.create(input(overrides));
    } catch (error: unknown) {
        if (error instanceof InvalidScreeningPlanError) return error.violations;
    }
    return [];
}

describe('ScreeningPlan', () => {
    it('defaults maxViewed to target*20', () => {
        expect(ScreeningPlan.create(input({ target: 30 })).maxViewed).toBe(600);
    });

    it('caps default maxViewed at 2000', () => {
        expect(ScreeningPlan.create(input({ target: 200 })).maxViewed).toBe(2000);
    });

    it('keeps explicit maxViewed', () => {
        expect(ScreeningPlan.create(input({ maxViewed: 50 })).maxViewed).toBe(50);
    });

    it('rejects target out of range with the range in the message', () => {
        expect(() => ScreeningPlan.create(input({ target: 500 }))).toThrow(
            InvalidScreeningPlanError,
        );
        expect(violationsOf({ target: 500 })[0]).toContain('1..200');
        expect(violationsOf({ target: 0 })).toHaveLength(1);
        expect(ScreeningPlan.create(input({ target: 1 })).target).toBe(1);
        expect(ScreeningPlan.create(input({ target: 200 })).target).toBe(200);
    });

    it('rejects maxViewed out of range', () => {
        expect(violationsOf({ maxViewed: 2001 })[0]).toContain('1..2000');
        expect(violationsOf({ maxViewed: 0 })).toHaveLength(1);
    });

    it('rejects non-integer target', () => {
        expect(violationsOf({ target: 1.5 })).toHaveLength(1);
    });

    it('limits title to 100 characters', () => {
        expect(violationsOf({ title: 'a'.repeat(101) })).toHaveLength(1);
        expect(violationsOf({ title: '' })).toHaveLength(1);
        expect(ScreeningPlan.create(input({ title: 'a'.repeat(100) })).title).toHaveLength(100);
    });

    it('collects all violations in one error', () => {
        expect(violationsOf({ target: 500, maxViewed: 5000, title: 'a'.repeat(101) })).toHaveLength(
            3,
        );
    });
});
