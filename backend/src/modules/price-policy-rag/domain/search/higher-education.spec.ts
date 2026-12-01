import { describe, expect, it } from 'vitest';
import { CatalogFilter } from './catalog-filter';
import { isHigherEducationRequest } from './higher-education';

const make = (
    kind: 'program' | 'course' | 'any',
    level?: string[],
    query: string | undefined = 'менеджмент',
): CatalogFilter => CatalogFilter.create(kind, level ? { level } : {}, query);

describe('isHigherEducationRequest', () => {
    it.each(['БАК', 'СПЦ', 'МАГ', 'АСП', 'ОРД'])('фильтр уровня %s - запрос о ВО', (code) => {
        expect(isHigherEducationRequest(make('any', [code]), [])).toBe(true);
    });

    it('только СПО - не ВО, даже если найдены программы ВО', () => {
        expect(isHigherEducationRequest(make('any', ['СПО']), ['БАК'])).toBe(false);
    });

    it('смешанный набор СПО и бакалавриат - ВО', () => {
        expect(isHigherEducationRequest(make('any', ['СПО', 'БАК']), [])).toBe(true);
    });

    it('уровень не задан: ВО, если среди найденных программ есть такой уровень', () => {
        expect(isHigherEducationRequest(make('any'), ['СПО', 'МАГ'])).toBe(true);
        expect(isHigherEducationRequest(make('program'), ['БАК'])).toBe(true);
    });

    it('уровень не задан и найдены только СПО или ничего - не ВО', () => {
        expect(isHigherEducationRequest(make('any'), ['СПО'])).toBe(false);
        expect(isHigherEducationRequest(make('any'), [])).toBe(false);
    });

    it('kind=course - не ВО', () => {
        expect(isHigherEducationRequest(make('course'), ['БАК'])).toBe(false);
    });
});
