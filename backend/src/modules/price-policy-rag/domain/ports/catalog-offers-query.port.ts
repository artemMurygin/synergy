import type { CatalogId } from '../catalog-id';
import type { CatalogOffer } from '../offers/catalog-offers';
import type { RawDocuments } from '../offers/parse-documents';

/** Данные записи для цен и документов; документы ещё не разобраны. */
export interface RawCatalogOffers {
    readonly sourceId: string;
    readonly kind: 'program' | 'course';
    readonly title: string;
    readonly offers: readonly CatalogOffer[];
    readonly documents: RawDocuments;
}

/** Запрос цен и документов одной записи каталога (read side). */
export abstract class CatalogOffersQueryPort {
    /** null — записи нет. */
    abstract load(id: CatalogId): Promise<RawCatalogOffers | null>;
}
