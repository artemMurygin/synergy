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
    /** Формы с кодами (для коротких подписей); нет в данных без кодов. */
    readonly formatItems?: readonly { readonly code: string; readonly name: string }[];
    /** Код уровня программы (БАК, СПО...); у курса null. */
    readonly levelCode?: string | null;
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
    /** Короткие подписи форм (D6). */
    readonly formatsShort: readonly string[];
    readonly price: string | null;
    readonly why: string;
    /** Поля первичного подбора; только у программ, пустое отсутствует. */
    readonly details?: ProgramCardDetails;
}
