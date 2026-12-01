import { CatalogIdFormatError, parseCatalogId, type CatalogId } from '../../domain/catalog-id';
import { CatalogIdInvalidError, CatalogRecordNotFoundError } from '../../domain/errors';
import type { CatalogOffers } from '../../domain/offers/catalog-offers';
import { parseDocuments } from '../../domain/offers/parse-documents';
import { buildPriceRange } from '../../domain/offers/price-range';
import type { CatalogOffersQueryPort } from '../../domain/ports/catalog-offers-query.port';

/** Цены и документы одной записи каталога; только чтение, без LLM. */
export class GetCatalogOffersUseCase {
    constructor(private readonly query: CatalogOffersQueryPort) {}

    async execute(sourceId: string): Promise<CatalogOffers> {
        const id = this.parseId(sourceId);
        const raw = await this.query.load(id);
        if (raw === null) throw new CatalogRecordNotFoundError(id.sourceId);
        return {
            sourceId: raw.sourceId,
            kind: raw.kind,
            title: raw.title,
            priceRange: buildPriceRange(raw.kind, raw.offers),
            offers: raw.offers,
            documents: parseDocuments(raw.documents),
        };
    }

    private parseId(raw: string): CatalogId {
        try {
            return parseCatalogId(raw);
        } catch (error) {
            if (error instanceof CatalogIdFormatError) throw new CatalogIdInvalidError(raw);
            throw error;
        }
    }
}
