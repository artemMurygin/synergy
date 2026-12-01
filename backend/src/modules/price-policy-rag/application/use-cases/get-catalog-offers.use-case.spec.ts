import { describe, expect, it, vi } from 'vitest';
import { BaseError } from '../../../../shared/errors/base.error';
import { CatalogIdInvalidError, CatalogRecordNotFoundError } from '../../domain/errors';
import type { RawCatalogOffers } from '../../domain/ports/catalog-offers-query.port';
import { GetCatalogOffersUseCase } from './get-catalog-offers.use-case';

const program: RawCatalogOffers = {
    sourceId: 'ПРГ-0160',
    kind: 'program',
    title: 'Менеджмент',
    offers: [
        {
            kind: 'program',
            studyFormat: 'ПКО',
            admissionBase: '11 кл.',
            tariff: null,
            duration: '4 г',
            hours: null,
            notes: null,
            prices: [
                { kind: 'standard', firstYear: 460000, nextYears: 425000 },
                { kind: 'standard', firstYear: 180000, nextYears: null },
            ],
        },
    ],
    documents: {
        curriculum: 'https://example.com/plan.pdf',
        qualificationPresentation: 'https://example.com/q.pdf',
    },
};

const course: RawCatalogOffers = {
    sourceId: 'КРС-0001',
    kind: 'course',
    title: 'Python',
    offers: [
        {
            kind: 'course',
            studyFormat: null,
            tariff: null,
            hours: 72,
            duration: '2 мес.',
            notes: null,
            prices: [{ kind: 'full', amount: 10000 }],
        },
    ],
    documents: {},
};

function useCase(result: RawCatalogOffers | null): {
    uc: GetCatalogOffersUseCase;
    load: ReturnType<typeof vi.fn>;
} {
    const load = vi.fn().mockResolvedValue(result);
    return { uc: new GetCatalogOffersUseCase({ load }), load };
}

describe('GetCatalogOffersUseCase', () => {
    it('неверный id -> CatalogIdInvalidError (BaseError), в порт не ходит', async () => {
        const { uc, load } = useCase(program);
        const error: unknown = await uc.execute('ABC-1').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogIdInvalidError);
        expect(error).toBeInstanceOf(BaseError);
        expect((error as CatalogIdInvalidError).code).toBe('CATALOG_ID_INVALID');
        expect(load).not.toHaveBeenCalled();
    });

    it('нет записи -> CatalogRecordNotFoundError (BaseError)', async () => {
        const { uc } = useCase(null);
        const error: unknown = await uc.execute('ПРГ-9999').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CatalogRecordNotFoundError);
        expect(error).toBeInstanceOf(BaseError);
        expect((error as CatalogRecordNotFoundError).code).toBe('CATALOG_RECORD_NOT_FOUND');
    });

    it('программа: диапазон цены за первый год, документы разобраны', async () => {
        const { uc, load } = useCase(program);
        const result = await uc.execute(' ПРГ-0160 ');
        expect(load).toHaveBeenCalledWith({ sourceId: 'ПРГ-0160', entity: 'program' });
        expect(result.sourceId).toBe('ПРГ-0160');
        expect(result.kind).toBe('program');
        expect(result.priceRange).toEqual({ min: 180000, max: 460000, period: 'first_year' });
        expect(result.offers).toEqual(program.offers);
        expect(result.documents.map((d) => [d.kind, d.url])).toEqual([
            ['curriculum', 'https://example.com/plan.pdf'],
            ['qualification_presentation', 'https://example.com/q.pdf'],
        ]);
    });

    it('курс: диапазон по полной цене, нет документов -> пустой список', async () => {
        const { uc } = useCase(course);
        const result = await uc.execute('КРС-0001');
        expect(result.kind).toBe('course');
        expect(result.priceRange).toEqual({ min: 10000, max: 10000, period: 'course' });
        expect(result.documents).toEqual([]);
    });

    it('нет цен -> priceRange null, offers пустой', async () => {
        const { uc } = useCase({ ...course, offers: [] });
        const result = await uc.execute('КРС-0001');
        expect(result.priceRange).toBeNull();
        expect(result.offers).toEqual([]);
    });
});
