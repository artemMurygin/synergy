import { describe, expect, it } from 'vitest';
import { dayTitle, shortDate, signed } from '../../../domain/quality-report/number-format';

describe('number-format', () => {
    it('дата базы коротко', () => {
        expect(shortDate('2026-12-12')).toBe('12 дек.');
        expect(shortDate('2026-03-05')).toBe('5 мар.');
        expect(shortDate('2026-05-02')).toBe('2 мая');
    });

    it('день в родительном падеже', () => {
        expect(dayTitle('2026-12-15')).toBe('15 декабря');
    });

    it('изменение со знаком: U+2212 и ноль без знака', () => {
        expect(signed(12)).toBe('+1,2%');
        expect(signed(-27)).toBe('−2,7%');
        expect(signed(0)).toBe('0,0%');
    });
});
