import { beforeEach, describe, expect, it } from 'vitest';
import { DeleteCatalogRecordUseCase } from '../../../application/use-cases/delete-catalog-record.use-case';
import {
    CatalogEditConflictError,
    CatalogEditForbiddenError,
    CatalogRecordNotFoundError,
} from '../../../domain/errors';
import { createProgramRecord } from '../../domain/catalog-record.fixtures';
import {
    EDITOR,
    FakeAccess,
    PlannedCatalogEditorStore,
} from '../../support/catalog-use-case-doubles';

describe('DeleteCatalogRecordUseCase', () => {
    let store: PlannedCatalogEditorStore;
    let access: FakeAccess;
    let useCase: DeleteCatalogRecordUseCase;

    beforeEach(() => {
        store = new PlannedCatalogEditorStore();
        store.seed(createProgramRecord());
        access = new FakeAccess();
        useCase = new DeleteCatalogRecordUseCase(access, store);
    });

    it('нет права: 403, запись цела', async () => {
        access.allowed = false;

        await expect(
            useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-0001', expectedVersion: 1 }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(store.get('ПРГ-0001')).toBeDefined();
    });

    it('неизвестная запись: 404', async () => {
        await expect(
            useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-9999', expectedVersion: 1 }),
        ).rejects.toBeInstanceOf(CatalogRecordNotFoundError);
    });

    it('актуальная версия: запись удалена, отметка is_deleted', async () => {
        await useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-0001', expectedVersion: 1 });

        expect(store.get('ПРГ-0001')).toBeUndefined();
        expect(store.documentOf('program', 'uuid-program')).toBeUndefined();
        expect(store.markOf('program', 'ПРГ-0001')).toMatchObject({
            isDeleted: true,
            updatedBy: EDITOR.userId,
            version: { value: 2 },
        });
    });

    it('устаревшая версия: 409 с актуальной записью, запись не удалена', async () => {
        const error = await useCase
            .execute({ editor: EDITOR, sourceId: 'ПРГ-0001', expectedVersion: 7 })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CatalogEditConflictError);
        expect((error as CatalogEditConflictError).entity).toMatchObject({ sourceId: 'ПРГ-0001' });
        expect(store.get('ПРГ-0001')).toBeDefined();
        expect(store.markOf('program', 'ПРГ-0001')).toBeUndefined();
    });
});
