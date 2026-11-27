import { describe, expect, it } from 'vitest';
import { InvalidReportDateError, ReportDate } from './report-date';

describe('ReportDate', () => {
    it('accepts a real YYYY-MM-DD date', () => {
        expect(ReportDate.parse('2026-11-26').value).toBe('2026-11-26');
    });

    it.each(['2026-1-5', '26-11-2026', '2026-11-26T00:00', '', 'latest'])(
        'rejects bad format %s',
        (raw) => {
            expect(() => ReportDate.parse(raw)).toThrow(InvalidReportDateError);
        },
    );

    it.each(['2026-02-30', '2026-13-01', '2025-02-29', '2026-00-10'])(
        'rejects non-existent date %s',
        (raw) => {
            expect(() => ReportDate.parse(raw)).toThrow(InvalidReportDateError);
        },
    );

    it('accepts a leap day', () => {
        expect(ReportDate.parse('2028-02-29').value).toBe('2028-02-29');
    });

    it('subtracts days across month and year borders', () => {
        expect(ReportDate.parse('2026-11-26').minusDays(2).value).toBe('2026-11-24');
        expect(ReportDate.parse('2026-01-01').minusDays(1).value).toBe('2025-12-31');
        expect(ReportDate.parse('2026-03-01').minusDays(90).value).toBe('2025-12-01');
    });

    it('compares dates', () => {
        const a = ReportDate.parse('2026-11-24');
        const b = ReportDate.parse('2026-11-26');
        expect(a.isBefore(b)).toBe(true);
        expect(b.isBefore(a)).toBe(false);
        expect(a.compareTo(b)).toBeLessThan(0);
        expect(b.compareTo(a)).toBeGreaterThan(0);
        expect(a.equals(ReportDate.parse('2026-11-24'))).toBe(true);
        expect(a.equals(b)).toBe(false);
    });
});
