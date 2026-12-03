import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    startCatalogHttpFixture,
    type CatalogHttpFixture,
} from '../../../../price-policy-rag/interface/http/testing/catalog-http-fixture';
import { CreateCatalogRecordUseCase } from '../../../application/use-cases/create-catalog-record.use-case';
import { DeleteCatalogRecordUseCase } from '../../../application/use-cases/delete-catalog-record.use-case';
import { EditCatalogRecordUseCase } from '../../../application/use-cases/edit-catalog-record.use-case';
import { GetCatalogRecordUseCase } from '../../../application/use-cases/get-catalog-record.use-case';
import { ListCatalogRecordsUseCase } from '../../../application/use-cases/list-catalog-records.use-case';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditForbiddenError,
    CatalogEditValidationError,
    CatalogOfferNotFoundError,
    CatalogRecordNotFoundError,
} from '../../../domain/errors';
import { RecordVersion } from '../../../domain/record-version';
import { registerCatalogEditorErrorStatuses } from '../../../interface/catalog-editor-error-status';
import { CatalogRecordsController } from '../../../interface/http/catalog-records.controller';
import { createProgramRecord } from '../../domain/catalog-record.fixtures';
import { PriceAmount } from '../../../domain/price-amount';

const list = { execute: vi.fn() };
const get = { execute: vi.fn() };
const create = { execute: vi.fn() };
const edit = { execute: vi.fn() };
const remove = { execute: vi.fn() };

const record = createProgramRecord({
    version: RecordVersion.of(2),
    offers: [
        {
            id: 'offer-1',
            studyFormatCode: 'distance',
            admissionBaseCode: 'grade11',
            tariff: null,
            duration: '4 года',
            hours: null,
            notes: null,
            prices: [
                {
                    id: 'price-1',
                    kind: 'standard',
                    period: 'first_year',
                    amount: PriceAmount.of(185000),
                },
            ],
        },
    ],
});

describe('CatalogRecordsController', () => {
    let fixture: CatalogHttpFixture;
    const base = (): string => `${fixture.base}/catalog/editor/records`;
    const one = (id = 'ПРГ-0001'): string => `${base()}/${encodeURIComponent(id)}`;
    const send = (method: string, url: string, body?: unknown, auth = true): Promise<Response> =>
        fetch(url, {
            method,
            headers: {
                ...(auth ? fixture.bearer() : {}),
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });

    beforeAll(async () => {
        registerCatalogEditorErrorStatuses();
        fixture = await startCatalogHttpFixture({
            controllers: [CatalogRecordsController],
            providers: [
                { provide: ListCatalogRecordsUseCase, useValue: list },
                { provide: GetCatalogRecordUseCase, useValue: get },
                { provide: CreateCatalogRecordUseCase, useValue: create },
                { provide: EditCatalogRecordUseCase, useValue: edit },
                { provide: DeleteCatalogRecordUseCase, useValue: remove },
            ],
        });
    });
    afterAll(async () => {
        await fixture.app.close();
    });
    beforeEach(() => {
        for (const m of [list, get, create, edit, remove]) m.execute.mockReset();
    });

    it('401 без токена', async () => {
        const res = await send('GET', `${base()}?kind=program`, undefined, false);
        expect(res.status).toBe(401);
    });

    describe('список', () => {
        it('передаёт разобранный запрос с значениями по умолчанию', async () => {
            list.execute.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
            const res = await send('GET', `${base()}?kind=program&q=психо&level=BAK`);
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
            expect(list.execute).toHaveBeenCalledWith({
                editor: { userId: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3' },
                query: {
                    kind: 'program',
                    q: 'психо',
                    level: 'BAK',
                    sort: 'source_id',
                    page: 1,
                    pageSize: 50,
                },
            });
        });

        it.each([
            ['pageSize=0', 'kind=program&pageSize=0'],
            ['pageSize=101', 'kind=program&pageSize=101'],
            ['page=0', 'kind=program&page=0'],
            ['нет kind', 'pageSize=10'],
            ['неизвестная сортировка', 'kind=program&sort=price'],
            ['level у курса', 'kind=course&level=BAK'],
            ['courseKind у программы', 'kind=program&courseKind=SHORT'],
        ])('400: %s', async (_name, query) => {
            const res = await send('GET', `${base()}?${query}`);
            expect(res.status).toBe(400);
            expect(list.execute).not.toHaveBeenCalled();
        });
    });

    describe('запись', () => {
        it('GET отдаёт запись целиком без внутреннего UUID записи', async () => {
            get.execute.mockResolvedValue(record);
            const res = await send('GET', one());
            expect(res.status).toBe(200);
            const body = (await res.json()) as Record<string, unknown>;
            expect(body).toMatchObject({
                sourceId: 'ПРГ-0001',
                kind: 'program',
                version: 2,
                qualificationProjectId: null,
                offers: [
                    {
                        id: 'offer-1',
                        studyFormat: 'distance',
                        admissionBase: 'grade11',
                        prices: [
                            {
                                id: 'price-1',
                                kind: 'standard',
                                period: 'first_year',
                                amount: 185000,
                            },
                        ],
                    },
                ],
            });
            expect(JSON.stringify(body)).not.toContain('uuid-program');
        });

        it('400 CATALOG_ID_INVALID на неверный sourceId', async () => {
            const res = await send('GET', one('XYZ-1'));
            expect(res.status).toBe(400);
            expect(((await res.json()) as { code: string }).code).toBe('CATALOG_ID_INVALID');
            expect(get.execute).not.toHaveBeenCalled();
        });

        it('POST создаёт запись: 201', async () => {
            create.execute.mockResolvedValue(record);
            const res = await send('POST', base(), {
                kind: 'program',
                direction: 'Психология',
                info: { about: 'Текст' },
            });
            expect(res.status).toBe(201);
            expect(create.execute).toHaveBeenCalledWith({
                editor: { userId: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3' },
                kind: 'program',
                fields: { direction: 'Психология' },
                info: { about: 'Текст' },
            });
        });

        it('POST без kind: 400', async () => {
            expect((await send('POST', base(), { direction: 'x' })).status).toBe(400);
        });

        it('PATCH передаёт версию и поля', async () => {
            edit.execute.mockResolvedValue(record);
            const res = await send('PATCH', one(), {
                version: 1,
                profile: 'Клиническая психология',
            });
            expect(res.status).toBe(200);
            expect(edit.execute).toHaveBeenCalledWith({
                editor: { userId: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3' },
                sourceId: 'ПРГ-0001',
                command: {
                    type: 'update-record',
                    expectedVersion: 1,
                    fields: { profile: 'Клиническая психология' },
                    info: undefined,
                },
            });
        });

        it('PATCH без версии: 400', async () => {
            expect((await send('PATCH', one(), { profile: 'x' })).status).toBe(400);
        });

        it('DELETE ?version= отвечает 204', async () => {
            remove.execute.mockResolvedValue(undefined);
            const res = await send('DELETE', `${one()}?version=3`);
            expect(res.status).toBe(204);
            expect(remove.execute).toHaveBeenCalledWith({
                editor: { userId: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3' },
                sourceId: 'ПРГ-0001',
                expectedVersion: 3,
            });
        });

        it('DELETE без version: 400', async () => {
            expect((await send('DELETE', one())).status).toBe(400);
        });
    });

    describe('варианты, цены, испытания', () => {
        beforeEach(() => edit.execute.mockResolvedValue(record));
        const commandOf = (): unknown =>
            (edit.execute.mock.calls[0] as [{ command: unknown }])[0].command;

        it('POST offers', async () => {
            const res = await send('POST', `${one()}/offers`, {
                version: 2,
                studyFormat: 'distance',
                admissionBase: 'grade11',
                duration: '4 года',
            });
            expect(res.status).toBe(200);
            expect(commandOf()).toEqual({
                type: 'add-offer',
                expectedVersion: 2,
                offer: { studyFormat: 'distance', admissionBase: 'grade11', duration: '4 года' },
            });
        });

        it('PATCH offers/:offerId', async () => {
            await send('PATCH', `${one()}/offers/offer-1`, { version: 2, hours: 72 });
            expect(commandOf()).toEqual({
                type: 'update-offer',
                expectedVersion: 2,
                offerId: 'offer-1',
                patch: { hours: 72 },
            });
        });

        it('PATCH offers: часы не целое - 400', async () => {
            const res = await send('PATCH', `${one()}/offers/offer-1`, { version: 2, hours: 0 });
            expect(res.status).toBe(400);
        });

        it('DELETE offers/:offerId?version=', async () => {
            const res = await send('DELETE', `${one()}/offers/offer-1?version=2`);
            expect(res.status).toBe(200);
            expect(commandOf()).toEqual({
                type: 'remove-offer',
                expectedVersion: 2,
                offerId: 'offer-1',
            });
        });

        it('POST prices', async () => {
            await send('POST', `${one()}/offers/offer-1/prices`, {
                version: 2,
                period: 'first_year',
                kind: 'standard',
                amount: 185000,
            });
            expect(commandOf()).toEqual({
                type: 'add-price',
                expectedVersion: 2,
                offerId: 'offer-1',
                price: { period: 'first_year', kind: 'standard', amount: 185000 },
            });
        });

        it.each([[-100], [1.234], [10_000_000_000]])('400 на сумму %s', async (amount) => {
            const res = await send('POST', `${one()}/offers/offer-1/prices`, {
                version: 2,
                kind: 'standard',
                amount,
            });
            expect(res.status).toBe(400);
            expect(edit.execute).not.toHaveBeenCalled();
        });

        it('PATCH и DELETE prices/:priceId', async () => {
            await send('PATCH', `${one()}/offers/offer-1/prices/price-1`, {
                version: 2,
                amount: 190000,
            });
            expect(commandOf()).toMatchObject({
                type: 'update-price',
                priceId: 'price-1',
                patch: { amount: 190000 },
            });
            edit.execute.mockClear();
            await send('DELETE', `${one()}/offers/offer-1/prices/price-1?version=2`);
            expect(commandOf()).toEqual({
                type: 'remove-price',
                expectedVersion: 2,
                offerId: 'offer-1',
                priceId: 'price-1',
            });
        });

        it('exams: POST, PATCH, DELETE', async () => {
            await send('POST', `${one()}/exams`, {
                version: 2,
                admissionBase: 'grade11',
                kind: 'required',
                text: 'Русский 40',
            });
            expect(commandOf()).toMatchObject({
                type: 'add-exam',
                exam: { kind: 'required', text: 'Русский 40' },
            });
            edit.execute.mockClear();
            await send('PATCH', `${one()}/exams/exam-1`, { version: 2, text: 'Новый' });
            expect(commandOf()).toMatchObject({
                type: 'update-exam',
                examId: 'exam-1',
                patch: { text: 'Новый' },
            });
            edit.execute.mockClear();
            await send('DELETE', `${one()}/exams/exam-1?version=2`);
            expect(commandOf()).toEqual({
                type: 'remove-exam',
                expectedVersion: 2,
                examId: 'exam-1',
            });
        });
    });

    describe('маппинг ошибок домена', () => {
        const patch = (): Promise<Response> => send('PATCH', one(), { version: 1, profile: 'x' });

        it('403 CATALOG_EDIT_FORBIDDEN', async () => {
            edit.execute.mockRejectedValue(new CatalogEditForbiddenError());
            const res = await patch();
            expect(res.status).toBe(403);
            expect(((await res.json()) as { code: string }).code).toBe('CATALOG_EDIT_FORBIDDEN');
        });

        it('404 записи, варианта', async () => {
            edit.execute.mockRejectedValueOnce(new CatalogRecordNotFoundError('ПРГ-0001'));
            const res = await patch();
            expect(res.status).toBe(404);
            expect(((await res.json()) as { code: string }).code).toBe('CATALOG_RECORD_NOT_FOUND');
            edit.execute.mockRejectedValueOnce(new CatalogOfferNotFoundError('o'));
            expect((await patch()).status).toBe(404);
        });

        it('400 с fieldErrors', async () => {
            edit.execute.mockRejectedValue(
                new CatalogEditValidationError({ level: 'нет такого кода' }),
            );
            const res = await patch();
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({
                code: 'CATALOG_EDIT_VALIDATION',
                fieldErrors: { level: 'нет такого кода' },
            });
        });

        it('409 CATALOG_EDIT_CONFLICT с актуальной записью', async () => {
            edit.execute.mockRejectedValue(new CatalogEditConflictError(1, 2, record));
            const res = await patch();
            expect(res.status).toBe(409);
            const body = (await res.json()) as {
                code: string;
                current: { sourceId: string; version: number };
            };
            expect(body.code).toBe('CATALOG_EDIT_CONFLICT');
            expect(body.current).toMatchObject({ sourceId: 'ПРГ-0001', version: 2 });
            expect(JSON.stringify(body)).not.toContain('uuid-program');
        });

        it('409 CATALOG_EDIT_DUPLICATE', async () => {
            edit.execute.mockRejectedValue(new CatalogEditDuplicateError('вариант'));
            const res = await patch();
            expect(res.status).toBe(409);
            expect(((await res.json()) as { code: string }).code).toBe('CATALOG_EDIT_DUPLICATE');
        });
    });
});
