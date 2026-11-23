import type { CardKind } from './card-price';

/** Данные карточки, прочитанные из БД (summary нужен для `why`, наружу не отдаётся). */
export interface CardData {
    readonly kind: CardKind;
    readonly id: string;
    /** Запись без source_id не выдаётся. */
    readonly sourceId: string | null;
    readonly title: string;
    readonly subtitle: string;
    readonly organisation: string | null;
    /** Названия форм подходящих вариантов. */
    readonly formats: readonly string[];
    readonly priceMin: number | null;
    readonly priceMax: number | null;
    readonly summary: string;
}

/** Карточка выдачи поиска. */
export interface CatalogCard {
    readonly kind: CardKind;
    readonly sourceId: string;
    readonly title: string;
    readonly subtitle: string;
    readonly organisation: string | null;
    readonly formats: readonly string[];
    readonly price: string | null;
    readonly why: string;
}
