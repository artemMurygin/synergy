import { describe, expect, it } from 'vitest';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';

describe('ReportDay.forFormation', () => {
    it('даёт вчерашние сутки по МСК', () => {
        const day = ReportDay.forFormation(new Date('2026-12-16T06:00:00Z'));
        expect(day.date).toBe('2026-12-15');
        expect(day.from.toISOString()).toBe('2026-12-14T21:00:00.000Z');
        expect(day.to.toISOString()).toBe('2026-12-15T21:00:00.000Z');
    });

    it('понедельник даёт воскресенье', () => {
        const day = ReportDay.forFormation(new Date('2026-12-14T06:00:00Z'));
        expect(day.date).toBe('2026-12-13');
    });

    it('1 января даёт 31 декабря прошлого года', () => {
        const day = ReportDay.forFormation(new Date('2027-01-01T06:00:00Z'));
        expect(day.date).toBe('2026-12-31');
        expect(day.from.toISOString()).toBe('2026-12-30T21:00:00.000Z');
        expect(day.to.toISOString()).toBe('2026-12-31T21:00:00.000Z');
    });

    it('в 00:30 МСК вчера считается по МСК, а не по UTC', () => {
        // 00:30 МСК 16 декабря = 21:30 UTC 15 декабря
        const day = ReportDay.forFormation(new Date('2026-12-15T21:30:00Z'));
        expect(day.date).toBe('2026-12-15');
        expect(day.to.toISOString()).toBe('2026-12-15T21:00:00.000Z');
    });
});

describe('ReportDepartment', () => {
    it('хранит id и название', () => {
        const d = ReportDepartment.create('d1', ' Отдел 1 ');
        expect(d.id).toBe('d1');
        expect(d.name).toBe('Отдел 1');
    });

    it('отклоняет пустое название и id', () => {
        expect(() => ReportDepartment.create('d1', '  ')).toThrow();
        expect(() => ReportDepartment.create('', 'Отдел')).toThrow();
    });
});
