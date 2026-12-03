import { describe, expect, it } from 'vitest';
import {
    assertDictionaryEntryDeletable,
    DictionaryCode,
    FormatGroupSet,
    needsRebuild,
    validateDictionaryEntry,
} from '../../domain/dictionary-entry';
import { CatalogEditValidationError, CatalogEntityInUseError } from '../../domain/errors';

const fields = (e: unknown): string[] => Object.keys((e as CatalogEditValidationError).fieldErrors);

describe('DictionaryCode', () => {
    it('обрезает пробелы', () => {
        expect(DictionaryCode.of('  bachelor ').value).toBe('bachelor');
    });
    it('принимает 64 символа', () => {
        expect(DictionaryCode.of('a'.repeat(64)).value).toHaveLength(64);
    });
    it.each(['', '   ', 'a'.repeat(65)])('отклоняет %j', (raw) => {
        expect(() => DictionaryCode.of(raw)).toThrow(CatalogEditValidationError);
    });
});

describe('FormatGroupSet', () => {
    it('принимает допустимые группы', () => {
        expect(FormatGroupSet.of(['distance', 'offline']).groups).toEqual(['distance', 'offline']);
    });
    it('пустой набор допустим', () => {
        expect(FormatGroupSet.of([]).groups).toEqual([]);
    });
    it('неизвестная группа - ошибка', () => {
        expect(() => FormatGroupSet.of(['distance', 'online'])).toThrow(CatalogEditValidationError);
    });
    it('повтор - ошибка', () => {
        expect(() => FormatGroupSet.of(['offline', 'offline'])).toThrow(CatalogEditValidationError);
    });
});

describe('validateDictionaryEntry', () => {
    it('нормализует код и название', () => {
        const r = validateDictionaryEntry('program_level', {
            code: ' spo ',
            name: ' СПО ',
            sortOrder: 3,
        });
        expect(r.code.value).toBe('spo');
        expect(r.name).toBe('СПО');
        expect(r.sortOrder).toBe(3);
        expect(r.groups).toBeNull();
    });

    it('пустое название и дробный sortOrder - ошибки по полям', () => {
        try {
            validateDictionaryEntry('course_kind', { code: 'x', name: ' ', sortOrder: 1.5 });
            expect.unreachable();
        } catch (e) {
            expect(fields(e).sort()).toEqual(['name', 'sortOrder']);
        }
    });

    it('пустой код - ошибка по code', () => {
        try {
            validateDictionaryEntry('course_kind', { code: ' ', name: 'x', sortOrder: 0 });
            expect.unreachable();
        } catch (e) {
            expect(fields(e)).toEqual(['code']);
        }
    });

    it('группы у форм обучения', () => {
        const r = validateDictionaryEntry('study_format', {
            code: 'zaochno',
            name: 'Заочная',
            sortOrder: 1,
            groups: ['distance'],
        });
        expect(r.groups?.groups).toEqual(['distance']);
    });

    it.each(['program_level', 'admission_base', 'course_kind'] as const)(
        'группы у %s - ошибка',
        (kind) => {
            try {
                validateDictionaryEntry(kind, {
                    code: 'x',
                    name: 'x',
                    sortOrder: 0,
                    groups: ['distance'],
                });
                expect.unreachable();
            } catch (e) {
                expect(fields(e)).toEqual(['groups']);
            }
        },
    );

    it('неверная группа у формы - ошибка по groups', () => {
        try {
            validateDictionaryEntry('study_format', {
                code: 'x',
                name: 'x',
                sortOrder: 0,
                groups: ['nope'],
            });
            expect.unreachable();
        } catch (e) {
            expect(fields(e)).toEqual(['groups']);
        }
    });
});

describe('assertDictionaryEntryDeletable', () => {
    it('usage = 0 - можно', () => {
        expect(() => {
            assertDictionaryEntryDeletable(0);
        }).not.toThrow();
    });
    it('usage > 0 - CatalogEntityInUseError с числом', () => {
        try {
            assertDictionaryEntryDeletable(12);
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(CatalogEntityInUseError);
            expect((e as CatalogEntityInUseError).usageCount).toBe(12);
        }
    });
});

describe('needsRebuild', () => {
    const base = { name: 'Бакалавриат', sortOrder: 1 };
    it('смена названия - да', () => {
        expect(needsRebuild(base, { ...base, name: 'Бакалавр' })).toBe(true);
    });
    it('смена порядка - да', () => {
        expect(needsRebuild(base, { ...base, sortOrder: 2 })).toBe(true);
    });
    it('без смены - нет', () => {
        expect(needsRebuild(base, { ...base })).toBe(false);
    });
});
