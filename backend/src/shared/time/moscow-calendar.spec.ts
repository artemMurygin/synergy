import { describe, expect, it } from 'vitest';
import { MoscowCalendar, type MoscowCalendarDescription } from './moscow-calendar';

const describeAt = (iso: string): MoscowCalendarDescription =>
    new MoscowCalendar(new Date(iso)).describe();

describe('MoscowCalendar', () => {
    it('переводит 22:30 UTC в следующие сутки по Москве', () => {
        const result = describeAt('2026-11-30T22:30:00Z');
        expect(result.date).toBe('2026-12-01');
        expect(result.time).toBe('01:30');
        expect(result.weekday).toBe('вторник');
        expect(result.timeZone).toBe('Europe/Moscow');
    });

    it('считает границы периодов во вторник 01.12.2026', () => {
        const { periods } = describeAt('2026-11-30T22:30:00Z');
        expect(periods.today).toEqual({ from: '2026-12-01', to: '2026-12-01' });
        expect(periods.yesterday).toEqual({ from: '2026-11-30', to: '2026-11-30' });
        expect(periods.currentWeek).toEqual({ from: '2026-11-30', to: '2026-12-06' });
        expect(periods.lastWeek).toEqual({ from: '2026-11-23', to: '2026-11-29' });
        expect(periods.currentMonth).toEqual({ from: '2026-12-01', to: '2026-12-31' });
        expect(periods.lastMonth).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    });

    it('неделя начинается с понедельника, в том числе в воскресенье', () => {
        const result = describeAt('2026-12-06T09:00:00Z');
        expect(result.weekday).toBe('воскресенье');
        expect(result.periods.currentWeek).toEqual({ from: '2026-11-30', to: '2026-12-06' });
        expect(result.periods.lastWeek).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    });

    it('в понедельник текущая неделя начинается в этот же день', () => {
        const result = describeAt('2026-11-30T09:00:00Z');
        expect(result.weekday).toBe('понедельник');
        expect(result.periods.currentWeek.from).toBe('2026-11-30');
        expect(result.periods.lastWeek).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    });

    it('переходит через год', () => {
        const { periods, date } = describeAt('2027-01-01T10:00:00Z');
        expect(date).toBe('2027-01-01');
        expect(periods.yesterday.from).toBe('2026-12-31');
        expect(periods.currentWeek).toEqual({ from: '2026-12-28', to: '2027-01-03' });
        expect(periods.lastMonth).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    });

    it('учитывает високосный февраль', () => {
        const leap = describeAt('2028-03-10T10:00:00Z');
        expect(leap.periods.lastMonth).toEqual({ from: '2028-02-01', to: '2028-02-29' });
        const regular = describeAt('2027-03-10T10:00:00Z');
        expect(regular.periods.lastMonth).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    });

    it('не зависит от последующих изменений исходной даты', () => {
        const now = new Date('2026-11-30T22:30:00Z');
        const calendar = new MoscowCalendar(now);
        now.setUTCFullYear(2000);
        expect(calendar.describe().date).toBe('2026-12-01');
    });
});
