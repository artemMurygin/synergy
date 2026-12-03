import { beforeEach, describe, expect, it } from 'vitest';
import { EditCatalogRecordUseCase } from '../../../application/use-cases/edit-catalog-record.use-case';
import type { CatalogRecordView } from '../../../application/catalog-record-view';
import type { CatalogRecord } from '../../../domain/catalog-record';
import {
    CatalogEditConflictError,
    CatalogEditForbiddenError,
    CatalogRecordNotFoundError,
} from '../../../domain/errors';
import { PriceAmount } from '../../../domain/price-amount';
import { createProgramRecord, DICTIONARIES } from '../../domain/catalog-record.fixtures';
import {
    EDITOR,
    FakeAccess,
    FakeLogger,
    FakeQueue,
    PlannedCatalogEditorStore,
} from '../../support/catalog-use-case-doubles';

const FORMAT = DICTIONARIES.codes.studyFormats[0];

function recordWithPrice(): CatalogRecord {
    return createProgramRecord({
        offers: [
            {
                id: 'offer-1',
                studyFormatCode: FORMAT,
                admissionBaseCode: null,
                tariff: null,
                duration: '4 года',
                hours: null,
                notes: null,
                prices: [
                    {
                        id: 'price-1',
                        kind: 'standard',
                        period: 'first_year',
                        amount: PriceAmount.of(100_000),
                    },
                ],
            },
        ],
    });
}

describe('EditCatalogRecordUseCase', () => {
    let store: PlannedCatalogEditorStore;
    let access: FakeAccess;
    let queue: FakeQueue;
    let useCase: EditCatalogRecordUseCase;
    let logger: FakeLogger;

    beforeEach(() => {
        store = new PlannedCatalogEditorStore();
        store.seed(recordWithPrice());
        access = new FakeAccess();
        queue = new FakeQueue();
        logger = new FakeLogger();
        useCase = new EditCatalogRecordUseCase(access, store, queue, logger.asPino());
    });

    const changePrice = (amount: number, expectedVersion: number): Promise<CatalogRecordView> =>
        useCase.execute({
            editor: EDITOR,
            sourceId: 'ПРГ-0001',
            command: {
                type: 'update-price',
                expectedVersion,
                offerId: 'offer-1',
                priceId: 'price-1',
                patch: { amount },
            },
        });

    it('нет права: 403 до чтения данных', async () => {
        access.allowed = false;

        await expect(changePrice(200_000, 1)).rejects.toBeInstanceOf(CatalogEditForbiddenError);
        expect(store.inner.transactions).toBe(0);
        expect(access.calls).toEqual([EDITOR.userId]);
    });

    it('неизвестная запись: 404', async () => {
        await expect(
            useCase.execute({
                editor: EDITOR,
                sourceId: 'ПРГ-9999',
                command: { type: 'update-record', expectedVersion: 1, fields: { notes: 'x' } },
            }),
        ).rejects.toBeInstanceOf(CatalogRecordNotFoundError);
        expect(queue.embeddings).toBe(0);
    });

    it('правка цены: запись, отметка, документ и задача эмбеддингов', async () => {
        const view = await changePrice(200_000, 1);

        expect(view.version.value).toBe(2);
        expect(view.mark.updatedBy).toBe(EDITOR.userId);
        expect(view.offers[0]?.prices[0]?.amount.rubles).toBe(200_000);
        expect(store.markOf('program', 'ПРГ-0001')?.version.value).toBe(2);
        expect(store.documentOf('program', 'uuid-program')?.summary).toContain('200');
        expect(queue.embeddings).toBe(1);
    });

    it('правка заметок не меняет хеш: задача не ставится', async () => {
        await changePrice(200_000, 1);
        expect(queue.embeddings).toBe(1);

        const view = await useCase.execute({
            editor: EDITOR,
            sourceId: 'ПРГ-0001',
            command: { type: 'update-record', expectedVersion: 2, fields: { notes: 'заметка' } },
        });

        expect(view.version.value).toBe(3);
        expect(queue.embeddings).toBe(1);
    });

    it('устаревшая версия: 409, данные и отметка не меняются, задачи нет', async () => {
        await changePrice(200_000, 1);
        const before = store.get('ПРГ-0001');

        await expect(changePrice(300_000, 1)).rejects.toBeInstanceOf(CatalogEditConflictError);

        expect(store.get('ПРГ-0001')).toBe(before);
        expect(store.markOf('program', 'ПРГ-0001')?.version.value).toBe(2);
        expect(queue.embeddings).toBe(1);
    });

    it('конфликт несёт актуальную запись', async () => {
        await changePrice(200_000, 1);

        const error = await changePrice(300_000, 1).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CatalogEditConflictError);
        expect((error as CatalogEditConflictError).entity).toMatchObject({
            sourceId: 'ПРГ-0001',
            version: { value: 2 },
        });
    });

    it('устаревшая версия важнее ошибки команды: вариант уже удалён - 409, а не 404', async () => {
        await changePrice(200_000, 1);

        const error = await useCase
            .execute({
                editor: EDITOR,
                sourceId: 'ПРГ-0001',
                command: {
                    type: 'update-price',
                    expectedVersion: 1,
                    offerId: 'offer-удалён',
                    priceId: 'price-1',
                    patch: { amount: 1 },
                },
            })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(CatalogEditConflictError);
        expect((error as CatalogEditConflictError).entity).toMatchObject({
            version: { value: 2 },
        });
        expect((error as CatalogEditConflictError).actualVersion).toBe(2);
    });

    it('сбой постановки эмбеддингов не ломает ответ и логируется с err', async () => {
        const failure = new Error('redis down');
        queue.enqueueEmbeddings = () => Promise.reject(failure);

        await changePrice(200_000, 1);

        expect(logger.warnings).toEqual([
            {
                fields: { err: failure, sourceId: 'ПРГ-0001' },
                message: 'Failed to enqueue embeddings refresh',
            },
        ]);
    });

    it('сбой пересборки документа откатывает правку и отметку', async () => {
        store.failOnUpsert = true;

        await expect(changePrice(200_000, 1)).rejects.toThrow('сбой пересборки');

        expect(store.get('ПРГ-0001')?.offers[0]?.prices[0]?.amount.rubles).toBe(100_000);
        expect(store.markOf('program', 'ПРГ-0001')).toBeUndefined();
        expect(queue.embeddings).toBe(0);
    });
});
