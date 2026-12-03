import { beforeEach, describe, expect, it } from 'vitest';
import { CreateCatalogRecordUseCase } from '../../../application/use-cases/create-catalog-record.use-case';
import {
    CatalogEditConflictError,
    CatalogEditForbiddenError,
    CatalogEditValidationError,
} from '../../../domain/errors';
import { createProgramRecord } from '../../domain/catalog-record.fixtures';
import {
    EDITOR,
    FakeAccess,
    FakeLogger,
    FakeQueue,
    PlannedCatalogEditorStore,
} from '../../support/catalog-use-case-doubles';

describe('CreateCatalogRecordUseCase', () => {
    let store: PlannedCatalogEditorStore;
    let access: FakeAccess;
    let queue: FakeQueue;
    let useCase: CreateCatalogRecordUseCase;

    beforeEach(() => {
        store = new PlannedCatalogEditorStore();
        store.seed(createProgramRecord({ ownerId: 'uuid-581', sourceId: 'ПРГ-0581' }));
        access = new FakeAccess();
        queue = new FakeQueue();
        useCase = new CreateCatalogRecordUseCase(access, store, queue, new FakeLogger().asPino());
    });

    it('нет права: 403, запись не создана', async () => {
        access.allowed = false;

        await expect(
            useCase.execute({
                editor: EDITOR,
                kind: 'program',
                fields: { direction: 'Психология' },
            }),
        ).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(store.inner.transactions).toBe(0);
    });

    it('новая программа получает ПРГ-0582, документ, отметку и задачу эмбеддингов', async () => {
        const view = await useCase.execute({
            editor: EDITOR,
            kind: 'program',
            fields: { direction: '  Психология ' },
        });

        expect(view.sourceId).toBe('ПРГ-0582');
        expect(view.fields).toMatchObject({ direction: 'Психология', specialization: null });
        expect(view.offers).toEqual([]);
        expect(view.version.value).toBe(2);
        expect(view.mark.updatedBy).toBe(EDITOR.userId);
        expect(store.get('ПРГ-0582')).toBeDefined();
        expect(store.markOf('program', 'ПРГ-0582')?.version.value).toBe(2);
        expect(store.documentOf('program', view.ownerId)?.summary).toContain('Психология');
        expect(queue.embeddings).toBe(1);
    });

    it('отметка с ключом новой записи уже есть - конфликт, запись не создана', async () => {
        const base = store.inner;
        const original = base.inTransaction.bind(base);
        base.inTransaction = ((work: Parameters<typeof original>[0]) =>
            original((tx) =>
                work({ ...tx, bumpMark: () => Promise.resolve(false) }),
            )) as typeof original;

        await expect(
            useCase.execute({
                editor: EDITOR,
                kind: 'program',
                fields: { direction: 'Психология' },
            }),
        ).rejects.toBeInstanceOf(CatalogEditConflictError);
        expect(store.get('ПРГ-0582')).toBeUndefined();
    });

    it('описание передаётся в запись', async () => {
        const view = await useCase.execute({
            editor: EDITOR,
            kind: 'course',
            fields: { name: 'Бухгалтерия' },
            info: { about: 'Курс для бухгалтеров', faq: '  ' },
        });

        expect(view.sourceId).toBe('КРС-0001');
        expect(view.info?.sections.about).toBe('Курс для бухгалтеров');
    });

    it('программа без специализации и направления: 400, ничего не создано', async () => {
        const error = await useCase
            .execute({ editor: EDITOR, kind: 'program', fields: { profile: 'x' } })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CatalogEditValidationError);
        expect((error as CatalogEditValidationError).fieldErrors).toHaveProperty('specialization');
        expect(store.inner.all()).toHaveLength(1);
        expect(queue.embeddings).toBe(0);
    });

    it('курс без названия: 400 с ошибкой поля name, в том числе при пустых полях', async () => {
        for (const fields of [{}, { name: '  ' }]) {
            const error = await useCase
                .execute({ editor: EDITOR, kind: 'course', fields })
                .catch((e: unknown) => e);

            expect(error).toBeInstanceOf(CatalogEditValidationError);
            expect((error as CatalogEditValidationError).fieldErrors).toHaveProperty('name');
        }
        expect(store.inner.all()).toHaveLength(1);
    });

    it('неизвестный код уровня: 400 с ошибкой поля level', async () => {
        const error = await useCase
            .execute({
                editor: EDITOR,
                kind: 'program',
                fields: { direction: 'Психология', level: 'PHD' },
            })
            .catch((e: unknown) => e);

        expect((error as CatalogEditValidationError).fieldErrors).toHaveProperty('level');
    });

    it('сбой пересборки документа откатывает создание', async () => {
        store.failOnUpsert = true;

        await expect(
            useCase.execute({
                editor: EDITOR,
                kind: 'program',
                fields: { direction: 'Психология' },
            }),
        ).rejects.toThrow('сбой пересборки');

        expect(store.get('ПРГ-0582')).toBeUndefined();
        expect(store.markOf('program', 'ПРГ-0582')).toBeUndefined();
    });
});
