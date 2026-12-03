import { RecordVersion } from './record-version';

export const ENTITY_TYPES = [
    'program',
    'course',
    'organisation',
    'qualification_project',
    'program_level',
    'study_format',
    'admission_base',
    'course_kind',
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

/** Версия и отметка ручной правки сущности (таблица catalog_editor_marks). */
export interface EntityMark {
    readonly entityType: EntityType;
    readonly entityKey: string;
    readonly version: RecordVersion;
    readonly updatedAt: Date | null;
    readonly updatedBy: string | null;
    /** Логин автора правки для ответов API (спека: имя сотрудника); `null` - автора нет. */
    readonly updatedByLogin?: string | null;
    readonly isDeleted: boolean;
}

/** Сущность, которую ни разу не правили: строки нет, версия 1. */
export function unmarkedEntity(entityType: EntityType, entityKey: string): EntityMark {
    return {
        entityType,
        entityKey,
        version: RecordVersion.initial(),
        updatedAt: null,
        updatedBy: null,
        isDeleted: false,
    };
}
