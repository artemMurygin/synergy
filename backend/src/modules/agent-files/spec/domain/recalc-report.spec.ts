import { describe, expect, it } from 'vitest';
import { RecalcRegistry } from '../../domain/recalc-registry';
import { RecalcReport } from '../../domain/recalc-report';

describe('RecalcReport.of', () => {
    it('is success without errors', () => {
        const report = RecalcReport.of({ totalFormulas: 120, errors: {} }, 50);

        expect(report.status).toBe('success');
        expect(report.totalErrors).toBe(0);
        expect(report.totalFormulas).toBe(120);
    });

    it('is errors_found and limits locations per error type', () => {
        const addresses = Array.from({ length: 5 }, (_, i) => `Лист!A${String(i + 1)}`);

        const report = RecalcReport.of(
            { totalFormulas: 10, errors: { '#DIV/0!': addresses, '#REF!': ['Лист!B1'] } },
            3,
        );

        expect(report.status).toBe('errors_found');
        expect(report.totalErrors).toBe(6);
        expect(report.errors['#DIV/0!']).toEqual({
            count: 5,
            locations: ['Лист!A1', 'Лист!A2', 'Лист!A3'],
            omitted: 2,
        });
        expect(report.errors['#REF!']).toEqual({ count: 1, locations: ['Лист!B1'], omitted: 0 });
    });

    it('keeps notComputed with cell and reason', () => {
        const report = RecalcReport.of(
            { totalFormulas: 1, errors: {}, notComputed: [{ cell: 'Лист!C2', reason: 'XLOOKUP' }] },
            50,
        );

        expect(report.notComputed).toEqual([{ cell: 'Лист!C2', reason: 'XLOOKUP' }]);
    });
});

describe('RecalcRegistry', () => {
    it('returns the report only for the same content hash', () => {
        const registry = new RecalcRegistry();
        const report = RecalcReport.of({ totalFormulas: 1, errors: {} }, 50);

        registry.record('a.xlsx', 'h1', report);

        expect(registry.lookup('a.xlsx', 'h1')).toBe(report);
        expect(registry.lookup('a.xlsx', 'h2')).toBeNull();
        expect(registry.lookup('b.xlsx', 'h1')).toBeNull();
    });
});
