import { beforeEach, describe, expect, it } from 'vitest';
import { GetCatalogRecordUseCase } from '../../../application/use-cases/get-catalog-record.use-case';
import { CatalogEditForbiddenError, CatalogRecordNotFoundError } from '../../../domain/errors';
import { createProgramRecord } from '../../domain/catalog-record.fixtures';
import {
    EDITOR,
    FakeAccess,
    PlannedCatalogEditorStore,
} from '../../support/catalog-use-case-doubles';

describe('GetCatalogRecordUseCase', () => {
    let store: PlannedCatalogEditorStore;
    let access: FakeAccess;
    let useCase: GetCatalogRecordUseCase;

    beforeEach(() => {
        store = new PlannedCatalogEditorStore();
        store.seed(createProgramRecord());
        access = new FakeAccess();
        useCase = new GetCatalogRecordUseCase(access, store);
    });

    it('нет права: 403, данные не читаются', async () => {
        access.allowed = false;

        await expect(
            useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-0001' }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(store.inner.transactions).toBe(0);
    });

    it('возвращает запись целиком', async () => {
        const view = await useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-0001' });

        expect(view.sourceId).toBe('ПРГ-0001');
        expect(view.version.value).toBe(1);
    });

    it('неизвестная запись: 404', async () => {
        await expect(
            useCase.execute({ editor: EDITOR, sourceId: 'ПРГ-9999' }),
        ).rejects.toBeInstanceOf(CatalogRecordNotFoundError);
    });
});
