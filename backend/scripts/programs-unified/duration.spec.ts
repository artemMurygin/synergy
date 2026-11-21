import { describe, expect, it } from 'vitest';
import { durationsIn, isCanonicalDuration, isDurationField, normalizeDuration } from './duration';

describe('normalizeDuration: канон «N г» | «N г M мес» | «M мес»', () => {
    it.each([
        ['4,6', '4 г 6 мес'],
        ['5,6', '5 г 6 мес'],
        ['4 г 6 м', '4 г 6 мес'],
        ['4г 6м', '4 г 6 мес'],
        ['5л 6м', '5 г 6 мес'],
        ['5 л 5 мес', '5 г 5 мес'],
        ['5 лет 6 мес', '5 г 6 мес'],
        ['3 года 10 мес', '3 г 10 мес'],
        ['2г.', '2 г'],
        ['3 года', '3 г'],
        ['1 год', '1 г'],
        ['5 лет', '5 г'],
        ['5 л', '5 г'],
        ['4 г ', '4 г'],
        ['6 месяцев', '6 мес'],
        ['2 месяца', '2 мес'],
        ['10 мес', '10 мес'],
        ['4,5 года', '4 г 6 мес'],
        ['5,5 лет', '5 г 6 мес'],
        ['3 г 10 мес', '3 г 10 мес'],
    ])('«%s» -> «%s»', (raw, want) => {
        expect(normalizeDuration(raw)).toBe(want);
    });

    it.each(['6 лет/5 лет 6 мес.', '2,3 года', '-', 'Уточнить срок по базе', '4 г 14 мес', ''])('неоднозначное «%s» не нормализуется', (raw) => {
        expect(normalizeDuration(raw)).toBeUndefined();
    });

    it('канон и поля сроков', () => {
        expect(['4 г', '4 г 6 мес', '10 мес'].every(isCanonicalDuration)).toBe(true);
        expect(['4 г 6 м', '5 лет', '4,6', '6 месяцев', '-'].some(isCanonicalDuration)).toBe(false);
        expect(isDurationField('offer.distance.grade11.duration')).toBe(true);
        expect(isDurationField('offer.distance.grade11.duration_with_po')).toBe(true);
        expect(isDurationField('program.addon.qualification_project.duration')).toBe(true);
        expect(isDurationField('offer.pko.grade9.price_first_year')).toBe(false);
    });
});

describe('durationsIn: сроки в тексте ячейки', () => {
    it('находит срок внутри ячейки с ценами и целую ячейку «4,6»', () => {
        expect(durationsIn('250 000/ 245 000\n3 г 10 мес')).toEqual(['3 г 10 мес']);
        expect(durationsIn('4,6')).toEqual(['4 г 6 мес']);
        expect(durationsIn('9 кл. - 2 г 10 мес')).toEqual(['2 г 10 мес']);
        expect(durationsIn('Заочная — 4,5 года (с ВО)')).toEqual(['4 г 6 мес']);
        expect(durationsIn('225 000/ 200 000 4 года')).toEqual(['4 г']);
        expect(durationsIn('3 месяца (72 часа)')).toEqual(['3 мес']);
        expect(durationsIn('250 000 Гарантия')).toEqual([]);
    });
});
