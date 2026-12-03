import { sql, type FragmentSqlToken } from 'slonik';
import type { DictionaryKind } from '../../domain/dictionary-entry';
import type { ImpactEntity } from '../../domain/ports/catalog-editor-query.port';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SMALLINT_MAX = 32767;

export const DICTIONARY_TABLES: Readonly<Record<DictionaryKind, string>> = {
    program_level: 'program_levels',
    study_format: 'study_formats',
    admission_base: 'admission_bases',
    course_kind: 'course_kinds',
};

/** Идентификатор значения справочника (smallint) или `null`, если строка не число. */
export function parseDictionaryId(id: string): number | null {
    if (!/^\d{1,5}$/.test(id)) return null;
    const n = Number(id);
    return n >= 1 && n <= SMALLINT_MAX ? n : null;
}

export function isOrganisationId(id: string): boolean {
    return UUID.test(id);
}

/**
 * Записи, ссылающиеся на сущность (D13): строки `(kind, id, source_id)`, kind = program|course.
 * `idExpression` - значение или колонка внешнего запроса. Связи: уровень - programs.program_level_id,
 * вид курса - courses.course_kind_id, форма - варианты программ и курсов, основа - варианты и испытания
 * программ, организация - программы и курсы. Запись не повторяется, даже если ссылок несколько.
 */
export function usageRows(entity: ImpactEntity, idExpression: FragmentSqlToken): FragmentSqlToken {
    switch (entity) {
        case 'program_level':
            return sql.fragment`
                SELECT 'program'::text AS kind, p.id, p.source_id FROM programs p
                WHERE p.program_level_id = ${idExpression}`;
        case 'course_kind':
            return sql.fragment`
                SELECT 'course'::text AS kind, c.id, c.source_id FROM courses c
                WHERE c.course_kind_id = ${idExpression}`;
        case 'study_format':
            return sql.fragment`
                SELECT 'program'::text AS kind, p.id, p.source_id FROM programs p
                WHERE EXISTS (SELECT 1 FROM program_offers o WHERE o.program_id = p.id AND o.study_format_id = ${idExpression})
                UNION ALL
                SELECT 'course'::text, c.id, c.source_id FROM courses c
                WHERE EXISTS (SELECT 1 FROM course_offers o WHERE o.course_id = c.id AND o.study_format_id = ${idExpression})`;
        case 'admission_base':
            return sql.fragment`
                SELECT 'program'::text AS kind, p.id, p.source_id FROM programs p
                WHERE EXISTS (SELECT 1 FROM program_offers o WHERE o.program_id = p.id AND o.admission_base_id = ${idExpression})
                   OR EXISTS (SELECT 1 FROM program_exams e WHERE e.program_id = p.id AND e.admission_base_id = ${idExpression})`;
        case 'organisation':
            return sql.fragment`
                SELECT 'program'::text AS kind, p.id, p.source_id FROM programs p
                WHERE p.organization_id = ${idExpression}
                UNION ALL
                SELECT 'course'::text, c.id, c.source_id FROM courses c
                WHERE c.organization_id = ${idExpression}`;
    }
}

/**
 * Ссылки на значение справочника: строки `(kind)`, kind = program|course, по одной на каждую ссылку
 * (вариант, испытание, программа, курс). В отличие от `usageRows`, запись с несколькими ссылками
 * считается несколько раз: это число из `usageCount` и из 409 CATALOG_ENTITY_IN_USE.
 */
export function referenceRows(
    kind: DictionaryKind,
    idExpression: FragmentSqlToken,
): FragmentSqlToken {
    switch (kind) {
        case 'program_level':
            return sql.fragment`
                SELECT 'program'::text AS kind FROM programs p WHERE p.program_level_id = ${idExpression}`;
        case 'course_kind':
            return sql.fragment`
                SELECT 'course'::text AS kind FROM courses c WHERE c.course_kind_id = ${idExpression}`;
        case 'study_format':
            return sql.fragment`
                SELECT 'program'::text AS kind FROM program_offers o WHERE o.study_format_id = ${idExpression}
                UNION ALL
                SELECT 'course'::text FROM course_offers o WHERE o.study_format_id = ${idExpression}`;
        case 'admission_base':
            return sql.fragment`
                SELECT 'program'::text AS kind FROM program_offers o WHERE o.admission_base_id = ${idExpression}
                UNION ALL
                SELECT 'program'::text FROM program_exams e WHERE e.admission_base_id = ${idExpression}`;
    }
}

/** Идентификатор-параметр нужного типа или `null`, если формат не подходит (ссылок нет). */
export function usageIdParameter(entity: ImpactEntity, id: string): FragmentSqlToken | null {
    if (entity === 'organisation') {
        return isOrganisationId(id) ? sql.fragment`${id}::uuid` : null;
    }
    const n = parseDictionaryId(id);
    return n === null ? null : sql.fragment`${n}::smallint`;
}
