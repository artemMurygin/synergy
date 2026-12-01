import { describe, expect, it } from 'vitest';
import { CatalogFilter } from './catalog-filter';
import { isExplicitProgramRequest, isProgramRequest } from './program-request';

const make = (
    kind: 'program' | 'course' | 'any',
    level?: string[],
    query: string | undefined = 'менеджмент',
): CatalogFilter => CatalogFilter.create(kind, level ? { level } : {}, query);

describe('isProgramRequest', () => {
    it.each(['БАК', 'СПЦ', 'МАГ', 'АСП', 'ОРД', 'СПО'])(
        'уровень %s задан - запрос о программах',
        (code) => {
            expect(isProgramRequest(make('any', [code]), false)).toBe(true);
            expect(isExplicitProgramRequest(make('any', [code]))).toBe(true);
        },
    );

    it('kind=program - запрос о программах, даже если ничего не найдено', () => {
        expect(isProgramRequest(make('program'), false)).toBe(true);
    });

    it('уровень не задан: решает, нашлись ли программы', () => {
        expect(isExplicitProgramRequest(make('any'))).toBe(false);
        expect(isProgramRequest(make('any'), true)).toBe(true);
        expect(isProgramRequest(make('any'), false)).toBe(false);
    });

    it('kind=course - нет', () => {
        expect(isProgramRequest(make('course'), true)).toBe(false);
        expect(isExplicitProgramRequest(make('course'))).toBe(false);
    });
});
