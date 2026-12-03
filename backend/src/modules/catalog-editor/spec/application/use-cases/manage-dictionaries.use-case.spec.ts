import { describe, expect, it } from 'vitest';
import { ManageDictionariesUseCase } from '../../../application/use-cases/manage-dictionaries.use-case';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditForbiddenError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
    CatalogEntityNotFoundError,
} from '../../../domain/errors';
import { RecordVersion } from '../../../domain/record-version';
import { FakeLogger } from '../../support/catalog-use-case-doubles';
import { EDITOR, FakeAccess, FakeQueue, InMemoryReferenceData } from './reference.fixtures';

function setup(): {
    access: FakeAccess;
    data: InMemoryReferenceData;
    queue: FakeQueue;
    useCase: ManageDictionariesUseCase;
} {
    const access = new FakeAccess();
    const data = new InMemoryReferenceData();
    const queue = new FakeQueue();
    const useCase = new ManageDictionariesUseCase(
        access,
        data,
        data,
        queue,
        new FakeLogger().asPino(),
        () => new Date(),
    );
    return { access, data, queue, useCase };
}

describe('ManageDictionariesUseCase', () => {
    it('без права ничего не делает', async () => {
        const { access, data, useCase } = setup();
        access.allowed = false;
        await expect(
            useCase.apply({
                editor: EDITOR,
                dictionary: 'course_kind',
                command: { type: 'create', fields: { code: 'x', name: 'X' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(data.transactions).toBe(0);
    });

    it('добавляет форму с группами, версия 2, пересборка не ставится', async () => {
        const { data, queue, useCase } = setup();
        data.addEntry('study_format', 'online', 'Онлайн', 1, ['distance']);
        const view = await useCase.apply({
            editor: EDITOR,
            dictionary: 'study_format',
            command: {
                type: 'create',
                fields: { code: ' course_vr ', name: 'Обучение в VR', groups: ['distance'] },
            },
        });
        expect(view).toMatchObject({
            code: 'course_vr',
            name: 'Обучение в VR',
            sortOrder: 2,
            groups: ['distance'],
            usageCount: 0,
            version: 2,
        });
        expect(queue.rebuilds).toEqual([]);
    });

    it('отклоняет пустой код, длинный код, неизвестную группу и группы не у формы', async () => {
        const { useCase } = setup();
        const create = (
            dictionary: 'study_format' | 'course_kind',
            fields: object,
        ): Promise<unknown> =>
            useCase.apply({
                editor: EDITOR,
                dictionary,
                command: { type: 'create', fields: fields as { code: string; name: string } },
            });
        await expect(create('course_kind', { code: ' ', name: 'X' })).rejects.toBeInstanceOf(
            CatalogEditValidationError,
        );
        await expect(
            create('course_kind', { code: 'a'.repeat(65), name: 'X' }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
        await expect(
            create('study_format', { code: 'x', name: 'X', groups: ['unknown'] }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
        await expect(
            create('course_kind', { code: 'x', name: 'X', groups: ['distance'] }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
    });

    it('повтор кода в справочнике - дубль, такой же код в другом справочнике допустим', async () => {
        const { data, useCase } = setup();
        data.addEntry('admission_base', 'spo', 'СПО');
        await expect(
            useCase.apply({
                editor: EDITOR,
                dictionary: 'admission_base',
                command: { type: 'create', fields: { code: 'spo', name: 'Другое' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
        await expect(
            useCase.apply({
                editor: EDITOR,
                dictionary: 'course_kind',
                command: { type: 'create', fields: { code: 'spo', name: 'Вид' } },
            }),
        ).resolves.toMatchObject({ code: 'spo' });
    });

    it('смена названия ставит пересборку по типу справочника после коммита', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('program_level', 'bak', 'БАК', 1);
        const view = await useCase.apply({
            editor: EDITOR,
            dictionary: 'program_level',
            command: {
                type: 'update',
                id: String(id),
                expectedVersion: 1,
                fields: { name: 'Бакалавриат (высшее образование)' },
            },
        });
        expect(view).toMatchObject({ name: 'Бакалавриат (высшее образование)', version: 2 });
        expect(queue.rebuilds).toEqual([{ entityType: 'program_level', entityId: String(id) }]);
    });

    it('смена порядка ставит пересборку', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('course_kind', 'k', 'Вид', 1);
        await useCase.apply({
            editor: EDITOR,
            dictionary: 'course_kind',
            command: {
                type: 'update',
                id: String(id),
                expectedVersion: 1,
                fields: { sortOrder: 5 },
            },
        });
        expect(queue.rebuilds).toEqual([{ entityType: 'course_kind', entityId: String(id) }]);
    });

    it('смена кода пересборку не ставит и связи не трогает', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('admission_base', 'spo', 'СПО', 1);
        data.setUsage('admission_base', String(id), { programs: 4 });
        const view = await useCase.apply({
            editor: EDITOR,
            dictionary: 'admission_base',
            command: {
                type: 'update',
                id: String(id),
                expectedVersion: 1,
                fields: { code: 'college' },
            },
        });
        expect(view).toMatchObject({ id, code: 'college', name: 'СПО', usageCount: 4 });
        expect(queue.rebuilds).toEqual([]);
    });

    it('смена групп формы пересборку не ставит, группы заменяются набором', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('study_format', 'online', 'Онлайн', 1, ['distance']);
        const view = await useCase.apply({
            editor: EDITOR,
            dictionary: 'study_format',
            command: {
                type: 'update',
                id: String(id),
                expectedVersion: 1,
                fields: { groups: ['part_time', 'evening_weekend'] },
            },
        });
        expect(view?.groups).toEqual(['part_time', 'evening_weekend']);
        expect(queue.rebuilds).toEqual([]);
    });

    it('правка без группы сохраняет прежние группы формы', async () => {
        const { data, useCase } = setup();
        const id = data.addEntry('study_format', 'online', 'Онлайн', 1, ['distance']);
        const view = await useCase.apply({
            editor: EDITOR,
            dictionary: 'study_format',
            command: {
                type: 'update',
                id: String(id),
                expectedVersion: 1,
                fields: { name: 'Дистанционно' },
            },
        });
        expect(view?.groups).toEqual(['distance']);
    });

    it('устаревшая версия - конфликт, данные и очередь не тронуты', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('course_kind', 'k', 'Вид', 1);
        data.setMarkVersion('course_kind', String(id), RecordVersion.of(2));
        await expect(
            useCase.apply({
                editor: EDITOR,
                dictionary: 'course_kind',
                command: {
                    type: 'update',
                    id: String(id),
                    expectedVersion: 1,
                    fields: { name: 'Новый' },
                },
            }),
        ).rejects.toBeInstanceOf(CatalogEditConflictError);
        expect(data.state.dictionaries.course_kind.get(id)?.name).toBe('Вид');
        expect(queue.rebuilds).toEqual([]);
    });

    it('неизвестное или нечисловое значение - не найдено', async () => {
        const { useCase } = setup();
        for (const id of ['999', 'abc']) {
            await expect(
                useCase.apply({
                    editor: EDITOR,
                    dictionary: 'course_kind',
                    command: { type: 'delete', id, expectedVersion: 1 },
                }),
            ).rejects.toBeInstanceOf(CatalogEntityNotFoundError);
        }
    });

    it('удаление используемой формы - 409 с числом 12, форма остаётся', async () => {
        const { data, useCase } = setup();
        const id = data.addEntry('study_format', 'online', 'Онлайн', 1);
        data.setUsage('study_format', String(id), { programs: 12 });
        const error = await useCase
            .apply({
                editor: EDITOR,
                dictionary: 'study_format',
                command: { type: 'delete', id: String(id), expectedVersion: 1 },
            })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogEntityInUseError);
        expect((error as CatalogEntityInUseError).usageCount).toBe(12);
        expect(data.state.dictionaries.study_format.has(id)).toBe(true);
    });

    it('удаление неиспользуемого значения возвращает null, пересборка не нужна', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addEntry('course_kind', 'k', 'Вид', 1);
        const result = await useCase.apply({
            editor: EDITOR,
            dictionary: 'course_kind',
            command: { type: 'delete', id: String(id), expectedVersion: 1 },
        });
        expect(result).toBeNull();
        expect(data.state.dictionaries.course_kind.has(id)).toBe(false);
        expect(data.markOf('course_kind', String(id))?.isDeleted).toBe(true);
        expect(queue.rebuilds).toEqual([]);
    });
});
