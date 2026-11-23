import type { CatalogId } from '../catalog-id';
import type { SectionValue } from '../details/catalog-details';
import type { DetailsEntity, DetailsSection } from '../details/details-sections';

/** Группа данных, читаемая одним запросом для всех записей (D10). */
export type SectionGroup =
    'overview' | 'prices' | 'exams' | 'texts' | 'qualification' | 'documents';

/** Внутренний id -> разделы, найденные в БД. */
export type SectionsById = Map<string, Partial<Record<DetailsSection, SectionValue>>>;

/** Запросы деталей записей каталога (read side). */
export abstract class CatalogDetailsQueryPort {
    /** source_id -> внутренний id; ненайденные в карту не попадают. */
    abstract resolveIds(
        entity: DetailsEntity,
        ids: readonly CatalogId[],
    ): Promise<Map<string, string>>;

    abstract loadSections(
        entity: DetailsEntity,
        ids: readonly string[],
        groups: readonly SectionGroup[],
    ): Promise<SectionsById>;
}
