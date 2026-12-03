import { describe, expect, it } from 'vitest';
import { ManageQualificationProjectsUseCase } from '../../../application/use-cases/manage-qualification-projects.use-case';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditForbiddenError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
    CatalogEntityNotFoundError,
} from '../../../domain/errors';
import { RecordVersion } from '../../../domain/record-version';
import { EDITOR, FakeAccess, FakeQueue, InMemoryReferenceData } from './reference.fixtures';

function setup(): {
    access: FakeAccess;
    data: InMemoryReferenceData;
    queue: FakeQueue;
    useCase: ManageQualificationProjectsUseCase;
} {
    const access = new FakeAccess();
    const data = new InMemoryReferenceData();
    const queue = new FakeQueue();
    const useCase = new ManageQualificationProjectsUseCase(access, data, data, () => new Date());
    return { access, data, queue, useCase };
}

describe('ManageQualificationProjectsUseCase', () => {
    it('list отдаёт проекты с числом программ и версией', async () => {
        const { data, useCase } = setup();
        const id = data.addProject({ name: 'Квалификация: психолог', faculty: 'Психологии' });
        data.setUsage('qualification_project', id, { programs: 3 });
        const list = await useCase.list({ editor: EDITOR });
        expect(list).toEqual([
            expect.objectContaining({
                id,
                name: 'Квалификация: психолог',
                faculty: 'Психологии',
                programsCount: 3,
                version: 1,
            }),
        ]);
    });

    it('без права ничего не делает', async () => {
        const { access, data, useCase } = setup();
        access.allowed = false;
        await expect(useCase.list({ editor: EDITOR })).rejects.toBeInstanceOf(
            CatalogEditForbiddenError,
        );
        await expect(
            useCase.apply({ editor: EDITOR, command: { type: 'create', fields: { name: 'X' } } }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(data.transactions).toBe(0);
    });

    it('создаёт проект: цена в рублях, версия 2, пересборка не ставится', async () => {
        const { data, queue, useCase } = setup();
        const view = await useCase.apply({
            editor: EDITOR,
            command: {
                type: 'create',
                fields: { faculty: 'Психологии', name: ' Квалификация ', price: 60000 },
            },
        });
        expect(view).toMatchObject({ name: 'Квалификация', price: 60000, version: 2 });
        expect(data.markOf('qualification_project', view?.id ?? '')?.updatedBy).toBe(EDITOR.userId);
        expect(queue.rebuilds).toEqual([]);
    });

    it('отклоняет пустое название, отрицательную цену и дубль «факультет + название»', async () => {
        const { data, useCase } = setup();
        data.addProject({ name: 'Проект', faculty: 'Психологии' });
        await expect(
            useCase.apply({ editor: EDITOR, command: { type: 'create', fields: { name: ' ' } } }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'create', fields: { name: 'Проект', price: -1 } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'create', fields: { name: 'проект', faculty: 'психологии' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
        expect(data.state.projects.size).toBe(1);
    });

    it('правка меняет только переданные поля, поднимает версию, без пересборки', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addProject({ name: 'Проект', duration: '6 месяцев', notes: 'заметка' });
        const view = await useCase.apply({
            editor: EDITOR,
            command: {
                type: 'update',
                id,
                expectedVersion: 1,
                fields: { duration: '1 год', notes: '' },
            },
        });
        expect(view).toMatchObject({
            name: 'Проект',
            duration: '1 год',
            notes: null,
            version: 2,
        });
        expect(queue.rebuilds).toEqual([]);
    });

    it('устаревшая версия - конфликт, данные не меняются', async () => {
        const { data, useCase } = setup();
        const id = data.addProject({ name: 'Проект' });
        data.setMarkVersion('qualification_project', id, RecordVersion.of(2));
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'update', id, expectedVersion: 1, fields: { name: 'Другой' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditConflictError);
        expect(data.state.projects.get(id)?.fields.name).toBe('Проект');
    });

    it('неизвестный проект - не найден', async () => {
        const { useCase } = setup();
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: {
                    type: 'delete',
                    id: '00000000-0000-4000-8000-000000000000',
                    expectedVersion: 1,
                },
            }),
        ).rejects.toBeInstanceOf(CatalogEntityNotFoundError);
    });

    it('удаление проекта с программами - 409 с числом 3', async () => {
        const { data, useCase } = setup();
        const id = data.addProject({ name: 'Проект' });
        data.setUsage('qualification_project', id, { programs: 3 });
        const error = await useCase
            .apply({ editor: EDITOR, command: { type: 'delete', id, expectedVersion: 1 } })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogEntityInUseError);
        expect((error as CatalogEntityInUseError).usageCount).toBe(3);
        expect(data.state.projects.has(id)).toBe(true);
    });

    it('удаление свободного проекта возвращает null и ставит отметку удаления', async () => {
        const { data, useCase } = setup();
        const id = data.addProject({ name: 'Проект' });
        expect(
            await useCase.apply({
                editor: EDITOR,
                command: { type: 'delete', id, expectedVersion: 1 },
            }),
        ).toBeNull();
        expect(data.state.projects.has(id)).toBe(false);
        expect(data.markOf('qualification_project', id)?.isDeleted).toBe(true);
    });
});
