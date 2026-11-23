import { normalizeEmpty } from './empty-value';

export type ParsedPrice =
    | { readonly kind: 'amount'; readonly amount: number; readonly note?: string }
    | { readonly kind: 'unparsed'; readonly raw: string };

const THOUSANDS_DOTS = /^\d{1,3}(\.\d{3})+$/;
const PLAIN_NUMBER = /^\d+(?:,\d+|\.\d+)?$/;

/** N2, N2a: цена -> число. Пусто -> null; не число -> unparsed (исходный текст). */
export function parsePrice(raw: string): ParsedPrice | null {
    const trimmed = normalizeEmpty(raw);
    if (trimmed === null) return null;
    if (/[\r\n]/.test(trimmed)) return { kind: 'unparsed', raw: trimmed };

    let body = trimmed;
    let note: string | undefined;
    const paren = /\(([^)]*)\)/.exec(body);
    if (paren) {
        note = normalizeEmpty(paren[1]) ?? undefined;
        body = body.replace(paren[0], ' ');
    }

    body = body
        .replace(/\s+/g, '')
        .replace(/₽/g, '')
        .replace(/(руб|р)\.?$/i, '');
    let multiplier = 1;
    if (/к$/i.test(body)) {
        multiplier = 1000;
        body = body.slice(0, -1);
    }

    let amount: number;
    if (THOUSANDS_DOTS.test(body)) {
        amount = Number(body.replace(/\./g, ''));
    } else if (PLAIN_NUMBER.test(body)) {
        amount = Number(body.replace(',', '.'));
    } else {
        return { kind: 'unparsed', raw: trimmed };
    }

    amount = Math.round(amount * multiplier * 100) / 100;
    return note === undefined ? { kind: 'amount', amount } : { kind: 'amount', amount, note };
}
