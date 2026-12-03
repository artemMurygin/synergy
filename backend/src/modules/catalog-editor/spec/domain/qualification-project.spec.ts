import { describe, expect, it } from 'vitest';
import {
    CatalogEditDuplicateError,
    type CatalogEditValidationError,
    CatalogEntityInUseError,
} from '../../domain/errors';
import {
    assertQualificationProjectDeletable,
    validateQualificationProject,
} from '../../domain/qualification-project';

const existing = [{ id: 'p1', faculty: 'Экономика', name: 'Проект А' }];

describe('validateQualificationProject', () => {
    it('нормализует поля, пустые строки - null, цена через PriceAmount', () => {
        const r = validateQualificationProject(
            {
                faculty: ' Право ',
                name: ' Проект Б ',
                intro: '  ',
                price: 185000.5,
                presentation: ' x ',
                curriculum: ' https://y ',
            },
            existing,
        );
        expect(r.faculty).toBe('Право');
        expect(r.name).toBe('Проект Б');
        expect(r.intro).toBeNull();
        expect(r.presentation).toBe('x');
        expect(r.curriculum).toBe('https://y');
        expect(r.price?.rubles).toBe(185000.5);
        expect(r.notes).toBeNull();
    });

    it('цена не задана - null', () => {
        expect(validateQualificationProject({ name: 'X' }, existing).price).toBeNull();
    });

    it('название обязательно', () => {
        try {
            validateQualificationProject({ name: '  ' }, existing);
            expect.unreachable();
        } catch (e) {
            expect((e as CatalogEditValidationError).fieldErrors).toHaveProperty('name');
        }
    });

    it.each([-1, 1.005])('цена %s отклоняется с ошибкой по полю price', (price) => {
        try {
            validateQualificationProject({ name: 'X', price }, existing);
            expect.unreachable();
        } catch (e) {
            expect((e as CatalogEditValidationError).fieldErrors).toHaveProperty('price');
        }
    });

    it('ключ «факультет + название» уникален без регистра', () => {
        expect(() =>
            validateQualificationProject({ faculty: 'экономика', name: ' проект а ' }, existing),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('то же название в другом факультете допустимо', () => {
        expect(() =>
            validateQualificationProject({ faculty: 'Право', name: 'Проект А' }, existing),
        ).not.toThrow();
    });

    it('сохранение самого проекта не считается дубликатом', () => {
        expect(() =>
            validateQualificationProject(
                { faculty: 'Экономика', name: 'Проект А' },
                existing,
                'p1',
            ),
        ).not.toThrow();
    });
});

describe('assertQualificationProjectDeletable', () => {
    it('без программ - можно', () => {
        expect(() => {
            assertQualificationProjectDeletable(0);
        }).not.toThrow();
    });

    it('с программами - CatalogEntityInUseError с числом', () => {
        try {
            assertQualificationProjectDeletable(3);
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(CatalogEntityInUseError);
            expect((e as CatalogEntityInUseError).usageCount).toBe(3);
        }
    });
});
