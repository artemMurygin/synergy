import { describe, expect, it } from 'vitest';
import { CatalogEditValidationError } from '../../domain/errors';
import { PriceAmount } from '../../domain/price-amount';

describe('PriceAmount', () => {
    it.each([0, 0.01, 185000, 1234.56, 9_999_999_999.99])('принимает %s', (n) => {
        expect(PriceAmount.of(n).rubles).toBe(n);
    });

    it.each([-100, -0.01, 10_000_000_000, 1.005, 0.001, NaN, Infinity])('отклоняет %s', (n) => {
        expect(() => PriceAmount.of(n)).toThrow(CatalogEditValidationError);
    });

    it('ошибка указывает поле amount', () => {
        try {
            PriceAmount.of(-1);
            expect.unreachable();
        } catch (e) {
            expect((e as CatalogEditValidationError).fieldErrors).toHaveProperty('amount');
        }
    });
});
