import type { DictionaryEntry, DictionaryKind } from '../dictionary-entry';
import type { EditImpact } from '../edit-impact';
import type { EntityMark } from '../entity-mark';
import type { RecordKind } from '../catalog-record';

export type CatalogRecordSort = 'source_id' | 'title' | 'updated_at';

/** Запрос списка записей: фильтры чужого вида отсекает слой HTTP, здесь они игнорируются. */
export interface CatalogRecordListQuery {
    readonly kind: RecordKind;
    readonly q?: string;
    /** Код уровня (только программы). */
    readonly level?: string;
    /** Код вида курса (только курсы). */
    readonly courseKind?: string;
    /** Идентификатор организации. */
    readonly organisation?: string;
    /** Код формы: у записи есть вариант с этой формой. */
    readonly studyFormat?: string;
    readonly sort: CatalogRecordSort;
    readonly page: number;
    readonly pageSize: number;
}

export interface CatalogRecordRow {
    readonly sourceId: string;
    readonly title: string;
    /** Профиль программы или направление курса. */
    readonly subtitle: string | null;
    readonly organisation: string | null;
    /** Код уровня (программа) или вида курса (курс). */
    readonly levelOrKind: string | null;
    readonly offersCount: number;
    /** Рубли; `null` - цен нет. */
    readonly minPrice: number | null;
    readonly maxPrice: number | null;
    readonly updatedAt: Date | null;
    /** Логин автора последней ручной правки. */
    readonly updatedBy: string | null;
    readonly version: number;
}

export interface CatalogRecordPage {
    readonly items: readonly CatalogRecordRow[];
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
}

export interface OrganisationRow {
    readonly id: string;
    readonly name: string;
    readonly notes: string | null;
    readonly programsCount: number;
    readonly coursesCount: number;
    readonly mark: EntityMark;
    readonly updatedByLogin: string | null;
}

export interface QualificationProjectRow {
    readonly id: string;
    readonly faculty: string | null;
    readonly name: string;
    readonly intro: string | null;
    readonly price: number | null;
    readonly paymentOptions: string | null;
    readonly duration: string | null;
    /** Ссылка на презентацию (`presentation`). */
    readonly presentation: string | null;
    /** Ссылка на учебный план (`curriculum`). */
    readonly curriculum: string | null;
    readonly shortDescription: string | null;
    readonly notes: string | null;
    readonly programsCount: number;
    readonly mark: EntityMark;
    readonly updatedByLogin: string | null;
}

export interface DictionaryEntryRow extends DictionaryEntry {
    readonly usageCount: number;
    readonly mark: EntityMark;
    readonly updatedByLogin: string | null;
}

/** Четыре справочника в порядке `sortOrder`. */
export type DictionaryRows = Readonly<Record<DictionaryKind, readonly DictionaryEntryRow[]>>;

/** Сущность, на которую ссылаются записи каталога. */
export type ImpactEntity = DictionaryKind | 'organisation';

/** Чтение для редактора: списки, справочники, подсчёт ссылок. */
export abstract class CatalogEditorQueryPort {
    abstract list(query: CatalogRecordListQuery): Promise<CatalogRecordPage>;

    abstract organisations(): Promise<readonly OrganisationRow[]>;

    abstract qualificationProjects(): Promise<readonly QualificationProjectRow[]>;

    abstract dictionaries(): Promise<DictionaryRows>;

    abstract impact(entity: ImpactEntity, id: string): Promise<EditImpact>;

    /** `source_id` программ и курсов, ссылающихся на сущность, по возрастанию. */
    abstract sourceIdsUsing(entity: ImpactEntity, id: string): Promise<readonly string[]>;
}
