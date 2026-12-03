import { CatalogEditValidationError } from './errors';

export const PRICE_AMOUNT_MAX = 9_999_999_999.99;

/** Сумма в рублях: 0..9 999 999 999,99, не больше двух знаков после запятой. */
export class PriceAmount {
    private constructor(readonly rubles: number) {}

    static of(rubles: number): PriceAmount {
        const kopecks = rubles * 100;
        const valid =
            typeof rubles === 'number' &&
            Number.isFinite(rubles) &&
            rubles >= 0 &&
            rubles <= PRICE_AMOUNT_MAX &&
            Math.abs(kopecks - Math.round(kopecks)) < 1e-6;
        if (!valid) {
            throw new CatalogEditValidationError({
                amount: 'сумма: от 0 до 9 999 999 999,99, не больше двух знаков после запятой',
            });
        }
        return new PriceAmount(Math.round(kopecks) / 100);
    }

    equals(other: PriceAmount): boolean {
        return this.rubles === other.rubles;
    }
}
