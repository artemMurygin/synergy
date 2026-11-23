import { describe, expect, it } from 'vitest';
import { formatPrice } from './card-price';

describe('formatPrice', () => {
    it('программа: диапазон с пояснением', () => {
        expect(formatPrice(100000, 150000.5, 'program')).toBe(
            '100 000–150 000,50 ₽ в год, первый год',
        );
    });

    it('программа: одна цена', () => {
        expect(formatPrice(90000, 90000, 'program')).toBe('90 000 ₽ в год, первый год');
    });

    it('курс: за курс', () => {
        expect(formatPrice(15000, 25000, 'course')).toBe('15 000–25 000 ₽ за курс');
        expect(formatPrice(15000, 15000, 'course')).toBe('15 000 ₽ за курс');
    });

    it('нет цены - null', () => {
        expect(formatPrice(null, null, 'program')).toBeNull();
        expect(formatPrice(null, 5, 'course')).toBeNull();
    });
});
