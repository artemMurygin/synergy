import type { CatalogOffer, PriceRange } from './catalog-offers';

/** Программа: обычная цена первого года; курс: полная цена, иначе единовременная. */
export function buildPriceRange(
    kind: 'program' | 'course',
    offers: readonly CatalogOffer[],
): PriceRange | null {
    const amounts: number[] = [];
    for (const offer of offers) {
        if (offer.kind === 'program') {
            for (const p of offer.prices) {
                if (p.kind === 'standard' && p.firstYear !== null) amounts.push(p.firstYear);
            }
        } else {
            const full = offer.prices.find((p) => p.kind === 'full' && p.amount !== null);
            const pick =
                full ?? offer.prices.find((p) => p.kind === 'lump_sum' && p.amount !== null);
            if (pick && pick.amount !== null) amounts.push(pick.amount);
        }
    }
    if (amounts.length === 0) return null;
    return {
        min: Math.min(...amounts),
        max: Math.max(...amounts),
        period: kind === 'program' ? 'first_year' : 'course',
    };
}
