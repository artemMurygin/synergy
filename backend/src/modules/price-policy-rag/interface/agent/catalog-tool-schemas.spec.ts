import { describe, expect, it } from 'vitest';
import { CATALOG_DICTIONARY_CODES } from '../../domain/catalog-dictionary-codes';
import { CatalogIdFormatError } from '../../domain/catalog-id';
import {
    COURSE_DETAILS_SECTIONS,
    PROGRAM_DETAILS_SECTIONS,
} from '../../domain/details/details-sections';
import { CatalogIdEntityMismatchError, InvalidDetailsSectionError } from '../../domain/errors';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import { FORMAT_GROUP_CODES } from '../../domain/search/format-groups';
import {
    GetDetailsToolInput,
    SearchCatalogToolInput,
    describeDomainError,
    formatValidationError,
    toModelJsonSchema,
    toSearchCatalogInput,
} from './catalog-tool-schemas';

describe('SearchCatalogToolInput', () => {
    it('подставляет kind=any и limit=8, фильтры необязательны', () => {
        const parsed = SearchCatalogToolInput.parse({ query: 'психолог' });
        expect(parsed.kind).toBe('any');
        expect(parsed.limit).toBe(8);
    });

    it('отклоняет лишние поля на верхнем уровне и в filters', () => {
        expect(SearchCatalogToolInput.safeParse({ query: 'x', foo: 1 }).success).toBe(false);
        expect(SearchCatalogToolInput.safeParse({ query: 'x', filters: { bar: 1 } }).success).toBe(
            false,
        );
    });

    it.each([
        ['limit 0', { query: 'x', limit: 0 }],
        ['limit 21', { query: 'x', limit: 21 }],
        ['query > 500', { query: 'я'.repeat(501) }],
        ['kind неизвестный', { query: 'x', kind: 'all' }],
        ['sort неизвестный', { query: 'x', sort: 'cheap' }],
        ['price_max <= 0', { filters: { price_max: 0 } }],
    ])('отклоняет границы: %s', (_name, input) => {
        expect(SearchCatalogToolInput.safeParse(input).success).toBe(false);
    });

    it('принимает граничные limit 1 и 20', () => {
        expect(SearchCatalogToolInput.safeParse({ query: 'x', limit: 1 }).success).toBe(true);
        expect(SearchCatalogToolInput.safeParse({ query: 'x', limit: 20 }).success).toBe(true);
    });

    it('enum фильтров строятся из констант домена', () => {
        for (const level of CATALOG_DICTIONARY_CODES.programLevels) {
            expect(SearchCatalogToolInput.safeParse({ filters: { level: [level] } }).success).toBe(
                true,
            );
        }
        for (const group of FORMAT_GROUP_CODES) {
            expect(
                SearchCatalogToolInput.safeParse({ filters: { format_group: [group] } }).success,
            ).toBe(true);
        }
        for (const base of CATALOG_DICTIONARY_CODES.admissionBases) {
            expect(
                SearchCatalogToolInput.safeParse({ filters: { admission_base: [base] } }).success,
            ).toBe(true);
        }
        for (const kind of CATALOG_DICTIONARY_CODES.courseKinds) {
            expect(
                SearchCatalogToolInput.safeParse({ filters: { course_kind: [kind] } }).success,
            ).toBe(true);
        }
    });

    it('ошибка неизвестного значения перечисляет допустимые', () => {
        const parsed = SearchCatalogToolInput.safeParse({ filters: { level: ['XXX'] } });
        expect(parsed.success).toBe(false);
        if (parsed.success) return;
        const text = formatValidationError(parsed.error, SearchCatalogToolInput);
        expect(text).toContain('filters.level');
        for (const level of CATALOG_DICTIONARY_CODES.programLevels) expect(text).toContain(level);
    });

    it('ошибка лишнего поля перечисляет допустимые поля', () => {
        const parsed = SearchCatalogToolInput.safeParse({ query: 'x', foo: 1 });
        if (parsed.success) throw new Error('ожидалась ошибка');
        const text = formatValidationError(parsed.error, SearchCatalogToolInput);
        expect(text).toContain('«foo»');
        expect(text).toContain('query');
        expect(text).toContain('filters');
    });

    it('toSearchCatalogInput: snake_case -> camelCase, сортировка по умолчанию зависит от query', () => {
        const withQuery = toSearchCatalogInput(
            SearchCatalogToolInput.parse({
                query: 'психолог',
                filters: {
                    format_group: ['distance'],
                    admission_base: ['grade11'],
                    price_max: 100000,
                    government_support: true,
                    course_kind: ['ПК'],
                    organisation: ['МФЮА'],
                    level: ['БАК'],
                },
            }),
        );
        expect(withQuery.sort).toBe('relevance');
        expect(withQuery.filters).toEqual({
            formatGroup: ['distance'],
            admissionBase: ['grade11'],
            priceMax: 100000,
            governmentSupport: true,
            courseKind: ['ПК'],
            organisation: ['МФЮА'],
            level: ['БАК'],
        });
        const noQuery = toSearchCatalogInput(
            SearchCatalogToolInput.parse({ filters: { level: ['БАК'] } }),
        );
        expect(noQuery.sort).toBe('price_asc');
        expect(noQuery.query).toBeUndefined();
    });
});

describe('GetDetailsToolInput', () => {
    const base = { entity: 'program', ids: ['ПРГ-0001'], fields: ['prices'] };

    it('принимает корректный вход', () => {
        expect(GetDetailsToolInput.safeParse(base).success).toBe(true);
    });

    it.each([
        ['ids пуст', { ...base, ids: [] }],
        ['ids > 5', { ...base, ids: Array.from({ length: 6 }, (_, i) => `ПРГ-000${String(i)}`) }],
        ['fields пуст', { ...base, fields: [] }],
        ['fields > 10', { ...base, fields: Array(11).fill('about') }],
        ['неизвестный раздел', { ...base, fields: ['nope'] }],
        ['лишнее поле', { ...base, extra: 1 }],
        ['entity неизвестный', { ...base, entity: 'x' }],
    ])('отклоняет: %s', (_name, input) => {
        expect(GetDetailsToolInput.safeParse(input).success).toBe(false);
    });

    it('enum разделов покрывает разделы программ и курсов', () => {
        for (const field of [...PROGRAM_DETAILS_SECTIONS, ...COURSE_DETAILS_SECTIONS]) {
            expect(GetDetailsToolInput.safeParse({ ...base, fields: [field] }).success).toBe(true);
        }
    });

    it('ошибка неизвестного раздела перечисляет допустимые', () => {
        const parsed = GetDetailsToolInput.safeParse({ ...base, fields: ['nope'] });
        if (parsed.success) throw new Error('ожидалась ошибка');
        const text = formatValidationError(parsed.error, GetDetailsToolInput);
        expect(text).toContain('exams');
        expect(text).toContain('faq');
    });
});

describe('describeDomainError', () => {
    it('превращает доменные ошибки в текст с допустимыми значениями', () => {
        expect(describeDomainError(new CatalogFilterError('нужен запрос или фильтр'))).toBe(
            'нужен запрос или фильтр',
        );
        expect(
            describeDomainError(
                new InvalidDetailsSectionError('course', ['exams'], ['faq', 'goals']),
            ),
        ).toContain('faq, goals');
        expect(describeDomainError(new CatalogIdFormatError('abc'))).toContain('ПРГ-NNNN');
        expect(
            describeDomainError(new CatalogIdEntityMismatchError('КРС-0001', 'program')),
        ).toContain('КРС-0001');
    });

    it('неизвестную ошибку не поглощает', () => {
        expect(describeDomainError(new Error('boom'))).toBeNull();
    });
});

describe('toModelJsonSchema', () => {
    it('не содержит ключевых слов валидации, допустимые значения уходят в описание', () => {
        const schema = JSON.stringify(toModelJsonSchema(SearchCatalogToolInput));
        expect(schema).not.toContain('additionalProperties');
        expect(schema).not.toContain('"enum"');
        expect(schema).toContain('distance');
    });
});
