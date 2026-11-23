import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { DetailText } from './detail-text';
import { InvalidPriorUsageError } from './errors';
import { IdeaDetails } from './idea-details';
import { PriorUsage } from './prior-usage';
import { ProcessText } from './process-text';

describe('PriorUsage', () => {
    it('requires details when used', () => {
        expect(() => PriorUsage.of({ used: true })).toThrow(InvalidPriorUsageError);
    });

    it('rejects blank details when used', () => {
        expect(() => PriorUsage.of({ used: true, details: '   ' })).toThrow(ArgumentInvalidError);
    });

    it('forbids details when not used', () => {
        expect(() => PriorUsage.of({ used: false, details: 'что-то' })).toThrow(
            InvalidPriorUsageError,
        );
    });

    it('is an argument error', () => {
        expect(new InvalidPriorUsageError('x')).toBeInstanceOf(ArgumentInvalidError);
    });

    it('builds used with trimmed details and not used without', () => {
        const used = PriorUsage.of({ used: true, details: ' пробовали ChatGPT ' });
        expect(used.used).toBe(true);
        expect(used.details?.value).toBe('пробовали ChatGPT');
        const notUsed = PriorUsage.of({ used: false });
        expect(notUsed.used).toBe(false);
        expect(notUsed.details).toBeNull();
    });
});

describe('IdeaDetails', () => {
    it('assembles the v2 field group', () => {
        const priorUsage = PriorUsage.of({ used: false });
        const details = IdeaDetails.of({
            desiredOutcome: ProcessText.of('результат'),
            dataSources: DetailText.of('1С'),
            companyBenefit: DetailText.of('экономия'),
            priorUsage,
        });
        expect(details.desiredOutcome.value).toBe('результат');
        expect(details.dataSources.value).toBe('1С');
        expect(details.companyBenefit.value).toBe('экономия');
        expect(details.priorUsage).toBe(priorUsage);
    });
});
