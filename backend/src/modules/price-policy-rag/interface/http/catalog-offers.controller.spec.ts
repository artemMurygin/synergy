import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GetCatalogOffersUseCase } from '../../application/use-cases/get-catalog-offers.use-case';
import { CatalogIdInvalidError, CatalogRecordNotFoundError } from '../../domain/errors';
import type { CatalogOffers } from '../../domain/offers/catalog-offers';
import { registerCatalogErrorStatuses } from '../catalog-error-status';
import { CatalogOffersController } from './catalog-offers.controller';
import { startCatalogHttpFixture, type CatalogHttpFixture } from './testing/catalog-http-fixture';

const getOffers = { execute: vi.fn() };

// Контракт с клиентами CC и MH: фикстуры ответа лежат в ui-kit, клиенты разбирают их Zod-схемами
// (UPDATE_CONTRACT=1 перезаписывает).
const CONTRACT_DIR = resolve(process.cwd(), '../ui-kit/src/chat/spec/offers/contract');
const update = process.env.UPDATE_CONTRACT === '1';

const offers: CatalogOffers = {
    sourceId: 'ПРГ-0160',
    kind: 'program',
    title: 'Менеджмент',
    priceRange: { min: 180000, max: 460000, period: 'first_year' },
    offers: [
        {
            kind: 'program',
            studyFormat: 'ПКО — программа классического обучения',
            admissionBase: '11 кл.',
            tariff: null,
            duration: '4 г',
            hours: null,
            notes: null,
            prices: [{ kind: 'standard', firstYear: 460000, nextYears: 425000 }],
        },
    ],
    documents: [
        {
            kind: 'curriculum',
            title: 'Учебный план',
            note: null,
            url: 'https://example.com/plan.pdf',
        },
    ],
};

describe('CatalogOffersController', () => {
    let fixture: CatalogHttpFixture;
    const url = (id: string): string =>
        `${fixture.base}/catalog/records/${encodeURIComponent(id)}/offers`;

    beforeAll(async () => {
        registerCatalogErrorStatuses();
        fixture = await startCatalogHttpFixture({
            controllers: [CatalogOffersController],
            providers: [{ provide: GetCatalogOffersUseCase, useValue: getOffers }],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        getOffers.execute.mockReset();
    });

    it('200: форма ответа D1, без внутреннего id', async () => {
        getOffers.execute.mockResolvedValue(offers);
        const res = await fetch(url('ПРГ-0160'), { headers: fixture.bearer() });
        expect(res.status).toBe(200);
        const { kind: _kind, ...wireOffer } = offers.offers[0];
        expect(await res.json()).toEqual({ ...offers, offers: [wireOffer] });
        expect(getOffers.execute).toHaveBeenCalledWith('ПРГ-0160');
    });

    it('200: нет цен -> priceRange null, пустые списки', async () => {
        getOffers.execute.mockResolvedValue({
            ...offers,
            priceRange: null,
            offers: [],
            documents: [],
        });
        const res = await fetch(url('ПРГ-0160'), { headers: fixture.bearer() });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ priceRange: null, offers: [], documents: [] });
    });

    it('курс: цены по видам оплаты', async () => {
        const course: CatalogOffers = {
            sourceId: 'КРС-0001',
            kind: 'course',
            title: 'Python',
            priceRange: { min: 10000, max: 10000, period: 'course' },
            offers: [
                {
                    kind: 'course',
                    studyFormat: null,
                    tariff: 'basic',
                    hours: 72,
                    duration: '2 мес.',
                    notes: null,
                    prices: [{ kind: 'full', amount: 10000 }],
                },
            ],
            documents: [],
        };
        getOffers.execute.mockResolvedValue(course);
        const res = await fetch(url('КРС-0001'), { headers: fixture.bearer() });
        const { kind: _kind, ...wireOffer } = course.offers[0];
        expect(await res.json()).toEqual({ ...course, offers: [wireOffer] });
    });

    it('400 CATALOG_ID_INVALID', async () => {
        getOffers.execute.mockRejectedValue(new CatalogIdInvalidError('abc'));
        const res = await fetch(url('abc'), { headers: fixture.bearer() });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: 'CATALOG_ID_INVALID' });
    });

    it('404 CATALOG_RECORD_NOT_FOUND', async () => {
        getOffers.execute.mockRejectedValue(new CatalogRecordNotFoundError('ПРГ-9999'));
        const res = await fetch(url('ПРГ-9999'), { headers: fixture.bearer() });
        expect(res.status).toBe(404);
        expect(await res.json()).toMatchObject({ code: 'CATALOG_RECORD_NOT_FOUND' });
    });

    it('401 без токена', async () => {
        const res = await fetch(url('ПРГ-0160'));
        expect(res.status).toBe(401);
        expect(getOffers.execute).not.toHaveBeenCalled();
    });

    describe('контрактные фикстуры для клиентов', () => {
        const course: CatalogOffers = {
            sourceId: 'КРС-0143',
            kind: 'course',
            title: 'Excel',
            priceRange: { min: 1000, max: 2000, period: 'course' },
            offers: [
                {
                    kind: 'course',
                    studyFormat: null,
                    tariff: 'Базовый',
                    hours: 72,
                    duration: '2 мес.',
                    notes: null,
                    prices: [
                        { kind: 'full', amount: 2000 },
                        { kind: 'installment', amount: 2400 },
                        { kind: 'lump_sum', amount: 1000 },
                    ],
                },
            ],
            documents: [
                {
                    kind: 'product_presentation',
                    title: 'Презентация',
                    note: 'Ссылка не указана',
                    url: null,
                },
            ],
        };
        const empty: CatalogOffers = {
            ...offers,
            priceRange: null,
            offers: [],
            documents: [],
        };
        const cases: readonly [string, CatalogOffers][] = [
            ['catalog-offers-program-response.json', offers],
            ['catalog-offers-course-response.json', course],
            ['catalog-offers-empty-response.json', empty],
        ];

        it.each(cases)('%s совпадает с ответом эндпоинта', async (name, value) => {
            getOffers.execute.mockResolvedValue(value);
            const res = await fetch(url(value.sourceId), { headers: fixture.bearer() });
            const actual = await res.json();
            const file = resolve(CONTRACT_DIR, name);
            if (update) writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
            expect(existsSync(file)).toBe(true);
            expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(actual);
        });
    });
});
