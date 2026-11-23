import { formatAmount } from '../search-document';

export type CardKind = 'program' | 'course';

/** Цена карточки с пояснением: программа - первый год, курс - за курс. */
export function formatPrice(min: number | null, max: number | null, kind: CardKind): string | null {
    if (min === null || max === null) return null;
    const amount = min === max ? formatAmount(min) : `${formatAmount(min)}–${formatAmount(max)}`;
    return `${amount} ₽ ${kind === 'program' ? 'в год, первый год' : 'за курс'}`;
}
