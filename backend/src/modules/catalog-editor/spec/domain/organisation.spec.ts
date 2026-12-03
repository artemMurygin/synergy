import { describe, expect, it } from 'vitest';
import {
    CatalogEditDuplicateError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
} from '../../domain/errors';
import { assertOrganisationDeletable, validateOrganisation } from '../../domain/organisation';

const existing = [
    { id: 'a', name: 'Университет Синергия' },
    { id: 'b', name: 'Колледж' },
];

describe('validateOrganisation', () => {
    it('обрезает название', () => {
        expect(validateOrganisation({ name: '  Новая  ' }, existing)).toEqual({ name: 'Новая' });
    });

    it.each(['', '   '])('пустое название %j - ошибка по полю name', (name) => {
        try {
            validateOrganisation({ name }, existing);
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(CatalogEditValidationError);
            expect((e as CatalogEditValidationError).fieldErrors).toHaveProperty('name');
        }
    });

    it('дубликат без учёта регистра и пробелов по краям', () => {
        expect(() => validateOrganisation({ name: '  университет СИНЕРГИЯ ' }, existing)).toThrow(
            CatalogEditDuplicateError,
        );
    });

    it('переименование в своё же название допустимо', () => {
        expect(validateOrganisation({ name: 'колледж' }, existing, 'b')).toEqual({
            name: 'колледж',
        });
    });

    it('переименование в чужое название - дубликат', () => {
        expect(() => validateOrganisation({ name: 'Колледж' }, existing, 'a')).toThrow(
            CatalogEditDuplicateError,
        );
    });
});

describe('assertOrganisationDeletable', () => {
    it('usage = 0 - можно', () => {
        expect(() => {
            assertOrganisationDeletable(0);
        }).not.toThrow();
    });

    it('usage > 0 - CatalogEntityInUseError с числом', () => {
        try {
            assertOrganisationDeletable(7);
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(CatalogEntityInUseError);
            expect((e as CatalogEntityInUseError).usageCount).toBe(7);
        }
    });
});
