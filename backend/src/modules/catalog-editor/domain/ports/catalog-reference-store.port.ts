import type { FormatGroup } from '../../../price-policy-rag/domain/search/format-groups';
import type { CatalogEditor } from '../catalog-editor';
import type { DictionaryEntry, DictionaryKind } from '../dictionary-entry';
import type { EntityMark, EntityType } from '../entity-mark';
import type { QualificationProjectFields } from '../qualification-project';
import type { RecordVersion } from '../record-version';

/** Организация под блокировкой: число ссылок (программы + курсы) и отметка. */
export interface LockedOrganisation {
    readonly id: string;
    readonly name: string;
    readonly notes: string | null;
    readonly programsCount: number;
    readonly coursesCount: number;
    readonly mark: EntityMark;
}

export interface LockedProject {
    readonly id: string;
    readonly fields: QualificationProjectFields;
    readonly programsCount: number;
    readonly mark: EntityMark;
}

export interface LockedDictionaryEntry {
    readonly dictionary: DictionaryKind;
    readonly entry: DictionaryEntry;
    readonly programsCount: number;
    readonly coursesCount: number;
    readonly mark: EntityMark;
}

/** Значение справочника для записи: `id` нет - вставка, группы заменяются набором целиком. */
export interface DictionaryEntryDraft {
    readonly id: number | null;
    readonly code: string;
    readonly name: string;
    readonly sortOrder: number;
    readonly groups: readonly FormatGroup[] | null;
}

/** Операции над организациями, проектами и справочниками внутри одной транзакции (D15). */
export interface CatalogReferenceTransaction {
    /** `FOR UPDATE` с отметкой и числом ссылок; нет сущности - `null`. */
    lockOrganisation(id: string): Promise<LockedOrganisation | null>;
    lockProject(id: string): Promise<LockedProject | null>;
    lockDictionaryEntry(
        dictionary: DictionaryKind,
        id: number,
    ): Promise<LockedDictionaryEntry | null>;

    /** `id` нет - вставка; `23505` - `CatalogEditDuplicateError`. Возвращает идентификатор. */
    saveOrganisation(input: { id: string | null; name: string }): Promise<string>;
    saveProject(input: { id: string | null; fields: QualificationProjectFields }): Promise<string>;
    saveDictionaryEntry(dictionary: DictionaryKind, draft: DictionaryEntryDraft): Promise<number>;

    /** `23503` - `CatalogEntityInUseError`. */
    deleteOrganisation(id: string): Promise<void>;
    deleteProject(id: string): Promise<void>;
    deleteDictionaryEntry(dictionary: DictionaryKind, id: number): Promise<void>;

    /** Отметка версии (D5): `false` - версия устарела, ничего не записано. */
    bumpMark(
        entityType: EntityType,
        entityKey: string,
        expected: RecordVersion,
        editor: CatalogEditor,
        at: Date,
        isDeleted?: boolean,
    ): Promise<boolean>;
}

export abstract class CatalogReferenceStorePort {
    abstract inTransaction<T>(work: (tx: CatalogReferenceTransaction) => Promise<T>): Promise<T>;
}
