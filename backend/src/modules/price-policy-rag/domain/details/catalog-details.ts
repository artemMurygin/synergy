import type { DetailsEntity, DetailsSection } from './details-sections';

export type SectionValue =
    | string
    | number
    | boolean
    | null
    | readonly SectionValue[]
    | { readonly [key: string]: SectionValue };

/** Запись ответа get_details: разделы, для которых нет данных, отсутствуют в `sections`. */
export interface CatalogDetailsRecord {
    readonly entity: DetailsEntity;
    readonly id: string;
    readonly sections: Readonly<Partial<Record<DetailsSection, SectionValue>>>;
}
