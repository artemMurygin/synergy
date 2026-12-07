import { describe, expect, it } from 'vitest';
import { ReportPeriod } from '../../../domain/quality-report/report-period';

describe('ReportPeriod.forFormation', () => {
    it('со 2-го числа: с 1-го числа текущего месяца 00:00 МСК до момента формирования', () => {
        const formedAt = new Date('2026-12-07T06:00:00Z');
        const p = ReportPeriod.forFormation(formedAt);
        expect(p.reportDate).toBe('2026-12-07');
        expect(p.reportMonth).toBe('2026-12-01');
        expect(p.from.toISOString()).toBe('2026-11-30T21:00:00.000Z');
        expect(p.to.toISOString()).toBe(formedAt.toISOString());
    });

    it('дата по МСК, а не по UTC (23:30 UTC уже следующий день)', () => {
        const p = ReportPeriod.forFormation(new Date('2026-12-06T23:30:00Z'));
        expect(p.reportDate).toBe('2026-12-07');
        expect(p.reportMonth).toBe('2026-12-01');
    });

    it('1-го числа: весь прошлый месяц', () => {
        const p = ReportPeriod.forFormation(new Date('2026-12-01T06:00:00Z'));
        expect(p.reportDate).toBe('2026-12-01');
        expect(p.reportMonth).toBe('2026-11-01');
        expect(p.from.toISOString()).toBe('2026-10-31T21:00:00.000Z');
        expect(p.to.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    });

    it('1 января: декабрь прошлого года', () => {
        const p = ReportPeriod.forFormation(new Date('2027-01-01T06:00:00Z'));
        expect(p.reportDate).toBe('2027-01-01');
        expect(p.reportMonth).toBe('2026-12-01');
        expect(p.from.toISOString()).toBe('2026-11-30T21:00:00.000Z');
        expect(p.to.toISOString()).toBe('2026-12-31T21:00:00.000Z');
    });
});
