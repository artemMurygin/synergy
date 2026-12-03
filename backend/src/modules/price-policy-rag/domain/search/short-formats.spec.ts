import { describe, expect, it } from 'vitest';
import { catalogDictionariesFromSeed } from '../catalog-dictionaries';
import { shortFormats as shortFormatsBy } from './short-formats';

const seedGroups = catalogDictionariesFromSeed().formatGroups;
const shortFormats = (formats: Parameters<typeof shortFormatsBy>[0]): readonly string[] =>
    shortFormatsBy(formats, seedGroups);

describe('shortFormats', () => {
    it('форма из группы заменяется подписью группы', () => {
        expect(shortFormats([{ code: 'distance', name: 'Дистанционная' }])).toEqual([
            'Дистанционно',
        ]);
        expect(shortFormats([{ code: 'pzo', name: 'ПЗО — заочная' }])).toEqual([
            'Очно-заочно или заочно',
        ]);
    });

    it('формы одной группы дают одну подпись', () => {
        expect(
            shortFormats([
                { code: 'distance', name: 'Дистанционная' },
                { code: 'pko_online', name: 'ПКО онлайн' },
            ]),
        ).toEqual(['Дистанционно']);
    });

    it('форма в нескольких группах даёт все подписи без повторов', () => {
        expect(
            shortFormats([
                { code: 'pvo_full', name: 'ПВО очная' },
                { code: 'pvd_full', name: 'ПВД очная' },
            ]),
        ).toEqual(['Очно', 'Вечером и в выходные']);
    });

    it('форма вне групп остаётся полным названием', () => {
        expect(shortFormats([{ code: 'tf', name: 'ТФ — трудовая функция' }])).toEqual([
            'ТФ — трудовая функция',
        ]);
        expect(shortFormats([{ code: 'unknown_code', name: 'Новая форма' }])).toEqual([
            'Новая форма',
        ]);
    });

    it('смесь: порядок по первому появлению, повторы убираются', () => {
        expect(
            shortFormats([
                { code: 'tf', name: 'ТФ' },
                { code: 'distance', name: 'Дистанционная' },
                { code: 'tf', name: 'ТФ' },
            ]),
        ).toEqual(['ТФ', 'Дистанционно']);
    });

    it('пустой список', () => {
        expect(shortFormats([])).toEqual([]);
    });

    it('состав групп берётся из переданных formatGroups, а не из кода', () => {
        const groups = { ...seedGroups, offline: ['distance'], distance: [] };
        expect(shortFormatsBy([{ code: 'distance', name: 'Дистанционная' }], groups)).toEqual([
            'Очно',
        ]);
        expect(shortFormatsBy([{ code: 'pko', name: 'ПКО' }], groups)).toEqual(['ПКО']);
    });
});
