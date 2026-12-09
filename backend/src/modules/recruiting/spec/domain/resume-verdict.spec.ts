import { describe, expect, it } from 'vitest';
import { InvalidResumeVerdictError } from '../../domain/errors';
import { ResumeVerdict, type ResumeVerdictInput } from '../../domain/resume-verdict';

function input(overrides: Partial<ResumeVerdictInput> = {}): ResumeVerdictInput {
    return { decision: 'match', score: 8, summary: 'Подходит', unverifiable: [], ...overrides };
}

describe('ResumeVerdict', () => {
    it('creates a valid verdict', () => {
        const verdict = ResumeVerdict.create(input());
        expect(verdict.decision).toBe('match');
        expect(verdict.score).toBe(8);
    });

    it.each([-1, 11, 5.5, Number.NaN])('rejects score %s', (score) => {
        expect(() => ResumeVerdict.create(input({ score }))).toThrow(InvalidResumeVerdictError);
    });

    it('accepts score bounds 0 and 10', () => {
        expect(ResumeVerdict.create(input({ score: 0 })).score).toBe(0);
        expect(ResumeVerdict.create(input({ score: 10 })).score).toBe(10);
    });

    it('limits summary to 500 characters', () => {
        expect(() => ResumeVerdict.create(input({ summary: 'a'.repeat(501) }))).toThrow(
            InvalidResumeVerdictError,
        );
        expect(ResumeVerdict.create(input({ summary: 'a'.repeat(500) })).summary).toHaveLength(500);
    });

    it('toSheetSummary returns the plain summary when nothing is unverifiable', () => {
        expect(ResumeVerdict.create(input()).toSheetSummary()).toBe('Подходит');
    });

    it('toSheetSummary appends the unverifiable line', () => {
        const verdict = ResumeVerdict.create(input({ unverifiable: ['английский C1', 'Python'] }));
        expect(verdict.toSheetSummary()).toBe('Подходит\nНе видно в выдаче: английский C1, Python');
    });
});
