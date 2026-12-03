import { sql, type FragmentSqlToken } from 'slonik';
import type { FormatGroup, FormatGroups } from '../../domain/search/format-groups';
import type { CatalogFilter } from '../../domain/search/catalog-filter';

/**
 * Фрагменты SQL поиска по каталогу (D6): фильтры - булевы предикаты в CTE `filtered`;
 * форма, база и цена проверяются на одном варианте (CTE `variants` -> `matched`).
 */

type Fragment = FragmentSqlToken;

const TRUE = sql.fragment`true`;

/** Коды форм, входящих хотя бы в одну из выбранных групп. */
export function formatCodes(groups: readonly FormatGroup[], formatGroups: FormatGroups): string[] {
    return [...new Set(groups.flatMap((group) => formatGroups[group]))];
}

/** Варианты программ и курсов в общем виде; цена программы - первый год standard, курса - full, иначе lump_sum. */
export const VARIANTS_CTE = sql.fragment`
    variants AS (
        SELECT 'program'::text AS kind, po.program_id AS owner_id, po.id AS offer_id,
               sf.id AS format_id, sf.code AS format_code, sf.name AS format_name,
               ab.code AS base_code, NULL::int AS hours, fy.amount::float8 AS price,
               po.duration AS duration, ab.name AS base_name, po.notes AS offer_notes
        FROM program_offers po
        JOIN study_formats sf ON sf.id = po.study_format_id
        LEFT JOIN admission_bases ab ON ab.id = po.admission_base_id
        LEFT JOIN offer_prices fy
            ON fy.offer_id = po.id AND fy.period = 'first_year' AND fy.kind = 'standard'
        UNION ALL
        SELECT 'course'::text, co.course_id, co.id,
               sf.id, sf.code, sf.name,
               NULL::text, co.hours, coalesce(cf.amount, cl.amount)::float8,
               NULL::text, NULL::text, NULL::text
        FROM course_offers co
        LEFT JOIN study_formats sf ON sf.id = co.study_format_id
        LEFT JOIN course_prices cf ON cf.course_offer_id = co.id AND cf.kind = 'full'
        LEFT JOIN course_prices cl ON cl.course_offer_id = co.id AND cl.kind = 'lump_sum'
    )`;

export interface VariantFlags {
    readonly format: Fragment;
    readonly base: Fragment;
    readonly price: Fragment;
    readonly given: { readonly format: boolean; readonly base: boolean; readonly price: boolean };
}

/** Предикаты уровня варианта над алиасом `v`; незаданный фильтр - `true`. Пустое значение не проходит. */
export function variantFlags(filter: CatalogFilter, formatGroups: FormatGroups): VariantFlags {
    const { formatGroup, admissionBase, priceMax } = filter.variant;
    return {
        format:
            formatGroup === undefined
                ? TRUE
                : sql.fragment`coalesce(v.format_code = ANY(${sql.array(formatCodes(formatGroup, formatGroups), 'text')}), false)`,
        base:
            admissionBase === undefined
                ? TRUE
                : sql.fragment`coalesce(v.base_code = ANY(${sql.array([...admissionBase], 'text')}), false)`,
        price:
            priceMax === undefined
                ? TRUE
                : sql.fragment`coalesce(v.price <= ${priceMax}::float8, false)`,
        given: {
            format: formatGroup !== undefined,
            base: admissionBase !== undefined,
            price: priceMax !== undefined,
        },
    };
}

export function hasVariantFilters(flags: VariantFlags): boolean {
    return flags.given.format || flags.given.base || flags.given.price;
}

/** Подходящие варианты записи: агрегаты для карточки, сортировки и фасетов. */
export function matchedCte(flags: VariantFlags): Fragment {
    return sql.fragment`
    matched AS (
        SELECT v.kind, v.owner_id,
               min(v.price) AS min_price, max(v.price) AS max_price, min(v.hours) AS min_hours,
               array_agg(DISTINCT v.format_name) FILTER (WHERE v.format_name IS NOT NULL) AS formats,
               jsonb_agg(DISTINCT jsonb_build_object('code', v.format_code, 'name', v.format_name))
                   FILTER (WHERE v.format_name IS NOT NULL) AS format_items,
               array_agg(DISTINCT nullif(btrim(v.duration), '')) AS durations,
               array_agg(DISTINCT nullif(btrim(v.base_name), '')) AS base_names,
               array_agg(DISTINCT nullif(btrim(v.offer_notes), '')) AS offer_notes_list
        FROM variants v
        WHERE ${flags.format} AND ${flags.base} AND ${flags.price}
        GROUP BY v.kind, v.owner_id
    )`;
}

function arrayPredicate(column: Fragment, values: readonly string[] | undefined): Fragment {
    return values === undefined
        ? TRUE
        : sql.fragment`coalesce(${column} = ANY(${sql.array([...values], 'text')}), false)`;
}

interface EntityPredicates {
    readonly organisation: Fragment;
    readonly level: Fragment;
    readonly governmentSupport: Fragment;
    readonly courseKind: Fragment;
}

export function entityPredicates(filter: CatalogFilter): EntityPredicates {
    const { organisation, level, governmentSupport, courseKind } = filter.entity;
    return {
        organisation: arrayPredicate(sql.fragment`o.name`, organisation),
        level: arrayPredicate(sql.fragment`pl.code`, level),
        governmentSupport:
            governmentSupport === undefined
                ? TRUE
                : sql.fragment`p.has_government_support = ${governmentSupport}`,
        courseKind: arrayPredicate(sql.fragment`ck.code`, courseKind),
    };
}

function includesProgram(filter: CatalogFilter): boolean {
    return filter.kind !== 'course';
}
function includesCourse(filter: CatalogFilter): boolean {
    return filter.kind !== 'program';
}

/** Название программы: направление и профиль. */
const PROGRAM_TITLE = sql.fragment`concat_ws(' — ', nullif(btrim(p.direction), ''), nullif(btrim(p.profile), ''))`;

/**
 * CTE `filtered`: записи, прошедшие фильтры. Колонки: kind, id, source_id, title, organisation,
 * level_code, course_kind_code. Запись без source_id не выдаётся.
 */
export function filteredCte(filter: CatalogFilter, flags: VariantFlags): Fragment {
    const entity = entityPredicates(filter);
    const variantFilters = hasVariantFilters(flags);
    const parts: Fragment[] = [];
    if (includesProgram(filter)) {
        parts.push(sql.fragment`
        SELECT 'program'::text AS kind, p.id, p.source_id, ${PROGRAM_TITLE} AS title,
               o.name AS organisation, pl.code AS level_code, NULL::text AS course_kind_code
        FROM programs p
        LEFT JOIN organisation o ON o.id = p.organization_id
        LEFT JOIN program_levels pl ON pl.id = p.program_level_id
        WHERE p.source_id IS NOT NULL
          AND ${entity.organisation} AND ${entity.level} AND ${entity.governmentSupport}
          AND ${variantFilters ? sql.fragment`EXISTS (SELECT 1 FROM matched m WHERE m.kind = 'program' AND m.owner_id = p.id)` : TRUE}`);
    }
    if (includesCourse(filter)) {
        parts.push(sql.fragment`
        SELECT 'course'::text AS kind, c.id, c.source_id, c.name AS title,
               o.name AS organisation, NULL::text AS level_code, ck.code AS course_kind_code
        FROM courses c
        LEFT JOIN organisation o ON o.id = c.organization_id
        LEFT JOIN course_kinds ck ON ck.id = c.course_kind_id
        WHERE c.source_id IS NOT NULL
          AND ${entity.organisation} AND ${entity.courseKind}
          AND ${variantFilters ? sql.fragment`EXISTS (SELECT 1 FROM matched m WHERE m.kind = 'course' AND m.owner_id = c.id)` : TRUE}`);
    }
    return sql.fragment`filtered AS (${sql.join(parts, sql.fragment` UNION ALL `)})`;
}

/** Префикс WITH: варианты, подходящие варианты и отфильтрованные записи. */
export function withFiltered(
    filter: CatalogFilter,
    formatGroups: FormatGroups,
    extra: readonly Fragment[] = [],
): Fragment {
    const flags = variantFlags(filter, formatGroups);
    return sql.fragment`WITH ${sql.join(
        [VARIANTS_CTE, matchedCte(flags), filteredCte(filter, flags), ...extra],
        sql.fragment`, `,
    )}`;
}

export { includesCourse, includesProgram };
