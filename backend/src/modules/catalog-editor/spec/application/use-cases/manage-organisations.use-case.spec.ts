import { describe, expect, it } from 'vitest';
import { ManageOrganisationsUseCase } from '../../../application/use-cases/manage-organisations.use-case';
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
    useCase: ManageOrganisationsUseCase;
    now: Date;
    logger: FakeLogger;
} {
    const access = new FakeAccess();
    const data = new InMemoryReferenceData();
    const queue = new FakeQueue();
    const now = new Date('2026-12-03T10:00:00Z');
    const logger = new FakeLogger();
    const useCase = new ManageOrganisationsUseCase(
        access,
        data,
        data,
        queue,
        logger.asPino(),
        () => now,
    );
    return { access, data, queue, useCase, now, logger };
}

describe('ManageOrganisationsUseCase', () => {
    it('list отдаёт организации с числом программ, курсов и версией', async () => {
        const { data, useCase } = setup();
        const id = data.addOrganisation('Синергия');
        data.setUsage('organisation', id, { programs: 40, courses: 2 });
        const list = await useCase.list({ editor: EDITOR });
        expect(list).toEqual([
            expect.objectContaining({
                id,
                name: 'Синергия',
                programsCount: 40,
                coursesCount: 2,
                version: 1,
            }),
        ]);
    });

    it('без права не читает и не меняет данные', async () => {
        const { access, data, useCase } = setup();
        access.allowed = false;
        await expect(useCase.list({ editor: EDITOR })).rejects.toBeInstanceOf(
            CatalogEditForbiddenError,
        );
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'create', fields: { name: 'Новая' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(data.transactions).toBe(0);
        expect(data.state.organisations.size).toBe(0);
    });

    it('создаёт организацию с отметкой и без пересборки', async () => {
        const { data, queue, useCase, now } = setup();
        const view = await useCase.apply({
            editor: EDITOR,
            command: { type: 'create', fields: { name: '  Новая  ' } },
        });
        expect(view).toMatchObject({ name: 'Новая', programsCount: 0, version: 2 });
        const id = view?.id ?? '';
        expect(data.markOf('organisation', id)).toMatchObject({
            updatedBy: EDITOR.userId,
            updatedAt: now,
        });
        expect(queue.rebuilds).toEqual([]);
    });

    it('отклоняет пустое название и дубль без учёта регистра', async () => {
        const { data, useCase } = setup();
        data.addOrganisation('Синергия');
        await expect(
            useCase.apply({ editor: EDITOR, command: { type: 'create', fields: { name: '   ' } } }),
        ).rejects.toBeInstanceOf(CatalogEditValidationError);
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'create', fields: { name: ' синергия ' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
        expect(data.state.organisations.size).toBe(1);
    });

    it('переименование ставит пересборку после коммита и поднимает версию', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addOrganisation('Старая');
        const view = await useCase.apply({
            editor: EDITOR,
            command: { type: 'update', id, expectedVersion: 1, fields: { name: 'Новая' } },
        });
        expect(view).toMatchObject({ id, name: 'Новая', version: 2 });
        expect(queue.rebuilds).toEqual([{ entityType: 'organisation', entityId: id }]);
    });

    it('сбой постановки пересборки не ломает ответ: правка уже сохранена', async () => {
        const { data, queue, useCase, logger } = setup();
        const failure = new Error('redis down');
        queue.enqueueRebuild = () => Promise.reject(failure);
        const id = data.addOrganisation('Старая');
        const view = await useCase.apply({
            editor: EDITOR,
            command: { type: 'update', id, expectedVersion: 1, fields: { name: 'Новая' } },
        });
        expect(view).toMatchObject({ id, name: 'Новая', version: 2 });
        expect(logger.warnings).toEqual([
            {
                fields: { err: failure, entityType: 'organisation', entityId: id },
                message: 'Failed to enqueue documents rebuild',
            },
        ]);
    });

    it('правка без смены названия пересборку не ставит', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addOrganisation('Та же');
        await useCase.apply({
            editor: EDITOR,
            command: { type: 'update', id, expectedVersion: 1, fields: { name: 'Та же' } },
        });
        expect(queue.rebuilds).toEqual([]);
    });

    it('устаревшая версия - конфликт, данные и очередь не тронуты', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addOrganisation('Старая');
        data.setMarkVersion('organisation', id, RecordVersion.of(3));
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: { type: 'update', id, expectedVersion: 1, fields: { name: 'Новая' } },
            }),
        ).rejects.toBeInstanceOf(CatalogEditConflictError);
        expect(data.state.organisations.get(id)?.name).toBe('Старая');
        expect(queue.rebuilds).toEqual([]);
    });

    it('неизвестная организация - не найдена', async () => {
        const { useCase } = setup();
        await expect(
            useCase.apply({
                editor: EDITOR,
                command: {
                    type: 'update',
                    id: '00000000-0000-4000-8000-000000000000',
                    expectedVersion: 1,
                    fields: { name: 'X' },
                },
            }),
        ).rejects.toBeInstanceOf(CatalogEntityNotFoundError);
    });

    it('удаление используемой организации - 409 с числом ссылок', async () => {
        const { data, useCase } = setup();
        const id = data.addOrganisation('Занятая');
        data.setUsage('organisation', id, { programs: 3, courses: 4 });
        const error = await useCase
            .apply({ editor: EDITOR, command: { type: 'delete', id, expectedVersion: 1 } })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogEntityInUseError);
        expect((error as CatalogEntityInUseError).usageCount).toBe(7);
        expect(data.state.organisations.has(id)).toBe(true);
    });

    it('удаление свободной организации возвращает null и ставит отметку удаления', async () => {
        const { data, queue, useCase } = setup();
        const id = data.addOrganisation('Свободная');
        const result = await useCase.apply({
            editor: EDITOR,
            command: { type: 'delete', id, expectedVersion: 1 },
        });
        expect(result).toBeNull();
        expect(data.state.organisations.has(id)).toBe(false);
        expect(data.markOf('organisation', id)).toMatchObject({ isDeleted: true });
        expect(queue.rebuilds).toEqual([]);
    });

    it('удаление с устаревшей версией - конфликт', async () => {
        const { data, useCase } = setup();
        const id = data.addOrganisation('Свободная');
        data.setMarkVersion('organisation', id, RecordVersion.of(2));
        await expect(
            useCase.apply({ editor: EDITOR, command: { type: 'delete', id, expectedVersion: 1 } }),
        ).rejects.toBeInstanceOf(CatalogEditConflictError);
        expect(data.state.organisations.has(id)).toBe(true);
    });
});
