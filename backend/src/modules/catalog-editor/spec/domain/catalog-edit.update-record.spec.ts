import { describe, expect, it } from 'vitest';
import { applyCatalogEdit } from '../../domain/catalog-edit';
import { CatalogEditConflictError, CatalogEditValidationError } from '../../domain/errors';
import {
    COURSE_FIELDS,
    createCourseRecord,
    createProgramRecord,
    DICTIONARIES,
} from './catalog-record.fixtures';
import type { ProgramFields } from '../../domain/catalog-record';

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
    try {
        fn();
    } catch (e) {
        expect(e).toBeInstanceOf(CatalogEditValidationError);
        return (e as CatalogEditValidationError).fieldErrors;
    }
    throw new Error('ожидалась CatalogEditValidationError');
}

const program = createProgramRecord();
const course = createCourseRecord();
const levelCode = DICTIONARIES.codes.programLevels[0];
const kindCode = DICTIONARIES.codes.courseKinds[0];

describe('update-record: идентификаторы организации и проекта', () => {
    it('неверный формат или несуществующий идентификатор - ошибка по полю, не SQL', () => {
        for (const field of ['organisationId', 'qualificationProjectId']) {
            try {
                applyCatalogEdit(
                    createProgramRecord(),
                    { type: 'update-record', expectedVersion: 1, fields: { [field]: 'abc' } },
                    DICTIONARIES,
                );
                expect.unreachable();
            } catch (error) {
                expect(error).toBeInstanceOf(CatalogEditValidationError);
                expect(Object.keys((error as CatalogEditValidationError).fieldErrors)).toEqual([
                    field,
                ]);
            }
        }
    });

    it('корректный UUID принимается, пустая строка очищает', () => {
        const id = '00000000-0000-0000-0000-000000000000';
        const change = applyCatalogEdit(
            createProgramRecord(),
            {
                type: 'update-record',
                expectedVersion: 1,
                fields: { organisationId: id, qualificationProjectId: '' },
            },
            DICTIONARIES,
        );
        expect(change.record.fields).toMatchObject({ organisationId: id });
        expect(change.record.qualificationProjectId).toBeNull();
    });
});

describe('applyCatalogEdit: update-record', () => {
    it('меняет только переданные поля', () => {
        const change = applyCatalogEdit(
            program,
            { type: 'update-record', expectedVersion: 1, fields: { profile: 'Клиническая' } },
            DICTIONARIES,
        );
        const fields = change.record.fields as ProgramFields;
        expect(fields.profile).toBe('Клиническая');
        expect(fields.specialization).toBe('Клиническая психология');
        expect(change.record.version.value).toBe(1);
    });

    it('обрезает строки, пустое становится null', () => {
        const change = applyCatalogEdit(
            program,
            {
                type: 'update-record',
                expectedVersion: 1,
                fields: { profile: '  Профиль  ', faculty: '   ', notes: '' },
            },
            DICTIONARIES,
        );
        const fields = change.record.fields as ProgramFields;
        expect(fields.profile).toBe('Профиль');
        expect(fields.faculty).toBeNull();
        expect(fields.notes).toBeNull();
    });

    it('программа: нужна специализация или направление', () => {
        const errors = fieldErrorsOf(() =>
            applyCatalogEdit(
                program,
                {
                    type: 'update-record',
                    expectedVersion: 1,
                    fields: { specialization: ' ', direction: null },
                },
                DICTIONARIES,
            ),
        );
        expect(errors).toHaveProperty('specialization');
    });

    it('программа: достаточно направления', () => {
        const change = applyCatalogEdit(
            program,
            { type: 'update-record', expectedVersion: 1, fields: { specialization: null } },
            DICTIONARIES,
        );
        expect((change.record.fields as ProgramFields).specialization).toBeNull();
    });

    it('курс: пустое название - ошибка поля name', () => {
        const errors = fieldErrorsOf(() =>
            applyCatalogEdit(
                course,
                { type: 'update-record', expectedVersion: 1, fields: { name: '  ' } },
                DICTIONARIES,
            ),
        );
        expect(errors).toHaveProperty('name');
    });

    it('неизвестный уровень и вид курса - ошибки полей', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    program,
                    { type: 'update-record', expectedVersion: 1, fields: { level: 'PHD' } },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('level');
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    course,
                    { type: 'update-record', expectedVersion: 1, fields: { courseKind: 'zzz' } },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('courseKind');
    });

    it('принимает коды справочников и сбрасывает уровень в null', () => {
        const withLevel = applyCatalogEdit(
            program,
            { type: 'update-record', expectedVersion: 1, fields: { level: levelCode } },
            DICTIONARIES,
        );
        expect((withLevel.record.fields as ProgramFields).level).toBe(levelCode);
        const reset = applyCatalogEdit(
            withLevel.record,
            { type: 'update-record', expectedVersion: 1, fields: { level: null } },
            DICTIONARIES,
        );
        expect((reset.record.fields as ProgramFields).level).toBeNull();
        const kind = applyCatalogEdit(
            course,
            { type: 'update-record', expectedVersion: 1, fields: { courseKind: kindCode } },
            DICTIONARIES,
        );
        expect(kind.record.fields).toMatchObject({
            courseKind: kindCode,
            name: COURSE_FIELDS.name,
        });
    });

    it('чужое для типа поле - ошибка', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    course,
                    { type: 'update-record', expectedVersion: 1, fields: { profile: 'x' } },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('profile');
    });

    it('проект Квалификация меняется у программы', () => {
        const change = applyCatalogEdit(
            program,
            {
                type: 'update-record',
                expectedVersion: 1,
                fields: { qualificationProjectId: '11111111-1111-4111-8111-111111111111' },
            },
            DICTIONARIES,
        );
        expect(change.record.qualificationProjectId).toBe('11111111-1111-4111-8111-111111111111');
    });

    it('описание создаётся при первом непустом разделе', () => {
        const change = applyCatalogEdit(
            course,
            {
                type: 'update-record',
                expectedVersion: 1,
                info: { about: '  Курс для бухгалтеров ' },
            },
            DICTIONARIES,
            () => 'new-info-id',
        );
        expect(change.record.info?.id).toBe('new-info-id');
        expect(change.record.info?.sections.about).toBe('Курс для бухгалтеров');
        expect(change.operations).toContainEqual(
            expect.objectContaining({ type: 'upsert-info', created: true }),
        );
    });

    it('пустой раздел не создаёт описание', () => {
        const change = applyCatalogEdit(
            course,
            { type: 'update-record', expectedVersion: 1, info: { about: '  ' } },
            DICTIONARIES,
        );
        expect(change.record.info).toBeNull();
    });

    it('существующее описание обновляется без создания', () => {
        const withInfo = createCourseRecord({
            info: { id: 'i1', sections: { about: 'старое', faq: 'q' } },
        });
        const change = applyCatalogEdit(
            withInfo,
            { type: 'update-record', expectedVersion: 1, info: { about: null } },
            DICTIONARIES,
        );
        expect(change.record.info?.id).toBe('i1');
        expect(change.record.info?.sections).toEqual({ about: null, faq: 'q' });
        expect(change.operations).toContainEqual(
            expect.objectContaining({ type: 'upsert-info', created: false }),
        );
    });

    it('раздел длиннее 50 000 символов - ошибка, ровно 50 000 - можно', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    course,
                    {
                        type: 'update-record',
                        expectedVersion: 1,
                        info: { about: 'я'.repeat(50_001) },
                    },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty(['info.about']);
        const ok = applyCatalogEdit(
            course,
            { type: 'update-record', expectedVersion: 1, info: { about: 'я'.repeat(50_000) } },
            DICTIONARIES,
        );
        expect(ok.record.info?.sections.about).toHaveLength(50_000);
    });

    it('неизвестный раздел описания - ошибка', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    course,
                    { type: 'update-record', expectedVersion: 1, info: { teachingCareer: 'x' } },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty(['info.teachingCareer']);
    });

    it('пустая команда - ошибка', () => {
        expect(() =>
            applyCatalogEdit(program, { type: 'update-record', expectedVersion: 1 }, DICTIONARIES),
        ).toThrow(CatalogEditValidationError);
        expect(() =>
            applyCatalogEdit(
                program,
                { type: 'update-record', expectedVersion: 1, fields: {}, info: {} },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditValidationError);
    });

    it('устаревшая версия - конфликт, запись не меняется', () => {
        expect(() =>
            applyCatalogEdit(
                program,
                { type: 'update-record', expectedVersion: 5, fields: { notes: 'x' } },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditConflictError);
    });

    it('не мутирует исходную запись', () => {
        applyCatalogEdit(
            program,
            { type: 'update-record', expectedVersion: 1, fields: { profile: 'X' } },
            DICTIONARIES,
        );
        expect((program.fields as ProgramFields).profile).toBeNull();
    });
});
