import { describe, expect, it } from 'vitest';
import { CatalogFilter, CatalogFilterError } from './catalog-filter';

describe('CatalogFilter.create', () => {
    it('разделяет фильтры сущности и варианта', () => {
        const filter = CatalogFilter.create('program', {
            level: ['БАК'],
            organisation: ['Синергия'],
            governmentSupport: true,
            formatGroup: ['distance'],
            admissionBase: ['grade11'],
            priceMax: 200000,
        });
        expect(filter.kind).toBe('program');
        expect(filter.skippedKind).toBeNull();
        expect(filter.entity).toEqual({
            organisation: ['Синергия'],
            level: ['БАК'],
            governmentSupport: true,
            courseKind: undefined,
        });
        expect(filter.variant).toEqual({
            formatGroup: ['distance'],
            admissionBase: ['grade11'],
            priceMax: 200000,
        });
    });

    it('kind=any с общими фильтрами остаётся any', () => {
        const filter = CatalogFilter.create('any', { formatGroup: ['offline'], priceMax: 1 });
        expect(filter.kind).toBe('any');
        expect(filter.skippedKind).toBeNull();
    });

    it('kind=any с фильтром только программ сужает до program и помечает пропуск курсов', () => {
        const filter = CatalogFilter.create('any', { level: ['БАК'] });
        expect(filter.kind).toBe('program');
        expect(filter.skippedKind).toEqual({ kind: 'course', filter: 'level' });
    });

    it('kind=any с фильтром только курсов сужает до course и помечает пропуск программ', () => {
        const filter = CatalogFilter.create('any', { courseKind: ['ПК'] });
        expect(filter.kind).toBe('course');
        expect(filter.skippedKind).toEqual({ kind: 'program', filter: 'course_kind' });
    });

    it('фильтры обоих типов - ошибка', () => {
        expect(() => CatalogFilter.create('any', { level: ['БАК'], courseKind: ['ПК'] })).toThrow(
            CatalogFilterError,
        );
        expect(() => CatalogFilter.create('any', { level: ['БАК'], courseKind: ['ПК'] })).toThrow(
            /программ.*курсов|курсов.*программ/,
        );
    });

    it('фильтр чужого типа при явном kind - ошибка с именем фильтра', () => {
        expect(() => CatalogFilter.create('course', { admissionBase: ['vo'] })).toThrow(
            /admission_base/,
        );
        expect(() => CatalogFilter.create('program', { courseKind: ['ПК'] })).toThrow(
            /course_kind/,
        );
    });

    it('пустой запрос без фильтров - ошибка', () => {
        expect(() => CatalogFilter.create('any', {}, undefined)).toThrow('нужен запрос или фильтр');
        expect(() => CatalogFilter.create('any', { level: [] }, '  ')).toThrow(
            'нужен запрос или фильтр',
        );
    });

    it('запрос без фильтров допустим', () => {
        const filter = CatalogFilter.create('any', {}, 'дизайн');
        expect(filter.hasFilters).toBe(false);
    });

    it('фильтр без запроса допустим', () => {
        const filter = CatalogFilter.create('any', { priceMax: 100000 });
        expect(filter.hasFilters).toBe(true);
    });

    it('пустые массивы считаются незаданными', () => {
        const filter = CatalogFilter.create('any', { level: [], priceMax: 5 });
        expect(filter.kind).toBe('any');
        expect(filter.entity.level).toBeUndefined();
    });
});
