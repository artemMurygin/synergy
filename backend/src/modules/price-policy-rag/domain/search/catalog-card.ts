import type { CardKind } from './card-price';
import type { ProgramCardDetails, RawProgramCardDetails } from './program-card-details';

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
    /** Сырые поля первичного подбора; только у программ. */
    readonly details?: RawProgramCardDetails;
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
    /** Поля первичного подбора; только у программ, пустое отсутствует. */
    readonly details?: ProgramCardDetails;
}
