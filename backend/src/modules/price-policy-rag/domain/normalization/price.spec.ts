import { describe, expect, it } from 'vitest';
import { parsePrice } from './price';

describe('parsePrice', () => {
    it('пусто -> null', () => {
        expect(parsePrice('')).toBeNull();
        expect(parsePrice(' - ')).toBeNull();
        expect(parsePrice('—')).toBeNull();
    });

    it('число с пробелом-разделителем тысяч', () => {
        expect(parsePrice('159 500')).toEqual({ kind: 'amount', amount: 159500 });
    });

    it('NBSP и U+202F как разделители', () => {
        expect(parsePrice('159 500')).toEqual({ kind: 'amount', amount: 159500 });
        expect(parsePrice('1 159 500')).toEqual({ kind: 'amount', amount: 1159500 });
    });

    it('суффикс к = x1000', () => {
        expect(parsePrice('200к')).toEqual({ kind: 'amount', amount: 200000 });
    });

    it('пояснение в скобках уходит в note, суффикс руб. отрезается', () => {
        expect(parsePrice('1 000 000 руб. (год)')).toEqual({
            kind: 'amount',
            amount: 1000000,
            note: 'год',
        });
    });

    it('точка между группами из трёх цифр - тысячи', () => {
        expect(parsePrice('130.000')).toEqual({ kind: 'amount', amount: 130000 });
        expect(parsePrice('1.130.000')).toEqual({ kind: 'amount', amount: 1130000 });
    });

    it('десятичная запятая', () => {
        expect(parsePrice('82 404,50')).toEqual({ kind: 'amount', amount: 82404.5 });
    });

    it('отрезает р. / ₽ / руб.', () => {
        expect(parsePrice('50 000 р.')).toEqual({ kind: 'amount', amount: 50000 });
        expect(parsePrice('50 000 ₽')).toEqual({ kind: 'amount', amount: 50000 });
        expect(parsePrice('50 000 руб.')).toEqual({ kind: 'amount', amount: 50000 });
    });

    it('диапазон, другая валюта и многострочная цена - unparsed', () => {
        expect(parsePrice('15 000-60 000')).toEqual({ kind: 'unparsed', raw: '15 000-60 000' });
        expect(parsePrice('10 000 $')).toEqual({ kind: 'unparsed', raw: '10 000 $' });
        expect(parsePrice('1 сем. 50 000\n2 сем. 60 000')).toEqual({
            kind: 'unparsed',
            raw: '1 сем. 50 000\n2 сем. 60 000',
        });
        expect(parsePrice('50 000\n60 000')).toEqual({ kind: 'unparsed', raw: '50 000\n60 000' });
    });
});
