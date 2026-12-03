import { sql, type DatabasePool, type FragmentSqlToken, type ListSqlToken } from 'slonik';
import { z } from 'zod';
import {
    CatalogSearchQueryPort,
    type FacetsResult,
} from '../../domain/ports/catalog-search-query.port';
import type { CatalogDictionaryReaderPort } from '../../domain/ports/catalog-dictionary-reader.port';
import type { CardData } from '../../domain/search/catalog-card';
import type { CatalogFilter } from '../../domain/search/catalog-filter';
import type { RelaxHints } from '../../domain/search/relax-hints';
import { RRF_K, type CandidateRef, type RankedCandidate } from '../../domain/search/rrf';
import type { FacetValue, Facets } from '../../domain/search/search-outcome';
import {
    entityPredicates,
    includesCourse,
    includesProgram,
    variantFlags,
    VARIANTS_CTE,
    withFiltered,
} from './catalog-search-sql';

/** Сколько кандидатов берёт каждая ветка (BM25 и вектор) до слияния. */
const BRANCH_LIMIT = 40;
const FACET_LIMIT = 10;

const kindSchema = z.enum(['program', 'course']);
const refRow = z.object({ kind: kindSchema, id: z.string() });
const candidateRow = z.object({
    kind: kindSchema,
    id: z.string(),
    rrf_score: z.coerce.number(),
    summary: z.string(),
});
const facetRow = z.object({
    dim: z.string(),
    value: z.string().nullable(),
    cnt: z.coerce.number().int(),
});
const cardRow = z.object({
    kind: kindSchema,
    id: z.string(),
    source_id: z.string().nullable(),
    title: z.string().nullable(),
    subtitle: z.string().nullable(),
    organisation: z.string().nullable(),
    formats: z.array(z.string()).nullable(),
    format_items: z.array(z.object({ code: z.string().nullable(), name: z.string() })).nullable(),
    level_code: z.string().nullable(),
    min_price: z.coerce.number().nullable(),
    max_price: z.coerce.number().nullable(),
    summary: z.string().nullable(),
    level_name: z.string().nullable(),
    has_government_support: z.boolean().nullable(),
    direction: z.string().nullable(),
    direction_code: z.string().nullable(),
    specialization: z.string().nullable(),
    profile: z.string().nullable(),
    qualification_diploma: z.string().nullable(),
    program_notes: z.string().nullable(),
    durations: z.array(z.string().nullable()).nullable(),
    base_names: z.array(z.string().nullable()).nullable(),
    offer_notes_list: z.array(z.string().nullable()).nullable(),
});

const FACET_DIMS = {
    kind: 'kind',
    level: 'level',
    format_group: 'formatGroup',
    organisation: 'organisation',
    course_kind: 'courseKind',
} as const;

function conjunction(names: readonly string[]): ListSqlToken | FragmentSqlToken {
    return names.length === 0
        ? sql.fragment`true`
        : sql.join(
              names.map((name) => sql.identifier([name])),
              sql.fragment` AND `,
          );
}

function vectorLiteral(vector: readonly number[]): string {
    return `[${vector.join(',')}]`;
}

/** Read side поиска по каталогу: Slonik, один запрос на операцию (D5, D6). */
export class CatalogSearchQuery extends CatalogSearchQueryPort {
    constructor(
        private readonly pool: DatabasePool,
        private readonly dictionaries: CatalogDictionaryReaderPort,
    ) {
        super();
    }

    async findCandidates(
        filter: CatalogFilter,
        query: string,
        queryVector: readonly number[] | null,
        embeddingModel: string,
        limit: number,
    ): Promise<RankedCandidate[]> {
        const { formatGroups } = await this.dictionaries.read();
        const bm25 = sql.fragment`
            bm25 AS (
                SELECT d.owner_type AS kind, d.owner_id AS id,
                       row_number() OVER (ORDER BY pdb.score(d.owner_id) DESC, d.owner_id) AS rnk
                FROM search_documents d
                WHERE d.summary ||| ${query}::text
                  AND EXISTS (SELECT 1 FROM filtered f WHERE f.kind = d.owner_type AND f.id = d.owner_id)
                ORDER BY pdb.score(d.owner_id) DESC, d.owner_id
                LIMIT ${BRANCH_LIMIT}
            )`;
        const ctes: FragmentSqlToken[] = [bm25];
        const branches: FragmentSqlToken[] = [sql.fragment`SELECT kind, id, rnk FROM bm25`];
        if (queryVector !== null) {
            // MATERIALIZED: отфильтрованные документы считаются полностью, порядок <=> точный (без HNSW).
            ctes.push(
                sql.fragment`
                docs AS MATERIALIZED (
                    SELECT d.owner_type AS kind, d.owner_id AS id, d.embedding
                    FROM search_documents d
                    JOIN filtered f ON f.kind = d.owner_type AND f.id = d.owner_id
                    WHERE d.embedding IS NOT NULL AND d.embedding_model = ${embeddingModel}
                )`,
                sql.fragment`
                vec AS (
                    SELECT kind, id,
                           row_number() OVER (ORDER BY embedding <=> ${vectorLiteral(queryVector)}::vector, id) AS rnk
                    FROM docs
                    ORDER BY embedding <=> ${vectorLiteral(queryVector)}::vector, id
                    LIMIT ${BRANCH_LIMIT}
                )`,
            );
            branches.push(sql.fragment`SELECT kind, id, rnk FROM vec`);
        }
        const fused = sql.fragment`
            fused AS (
                SELECT kind, id, sum(1.0 / (${RRF_K} + rnk))::float8 AS rrf_score
                FROM (${sql.join(branches, sql.fragment` UNION ALL `)}) ranked
                GROUP BY kind, id
                ORDER BY rrf_score DESC, id
                LIMIT ${limit}
            )`;
        ctes.push(fused);
        const statement = sql.unsafe`
            ${withFiltered(filter, formatGroups, ctes)}
            SELECT fused.kind, fused.id, fused.rrf_score, d.summary
            FROM fused
            JOIN search_documents d ON d.owner_type = fused.kind AND d.owner_id = fused.id
            ORDER BY fused.rrf_score DESC, fused.id`;
        const rows = await this.pool.transaction(async (tx) => {
            await tx.query(sql.unsafe`SET LOCAL paradedb.planner_warnings = off`);
            return tx.any(statement);
        });
        return rows.map((raw) => {
            const row = candidateRow.parse(raw);
            return { kind: row.kind, id: row.id, rrfScore: row.rrf_score, summary: row.summary };
        });
    }

    async findFiltered(
        filter: CatalogFilter,
        sort: 'price_asc' | 'title',
        limit: number,
    ): Promise<CandidateRef[]> {
        const { formatGroups } = await this.dictionaries.read();
        const order =
            sort === 'price_asc'
                ? sql.fragment`m.min_price ASC NULLS LAST, f.title ASC, f.id`
                : sql.fragment`f.title ASC, f.id`;
        const rows = await this.pool.any(sql.unsafe`
            ${withFiltered(filter, formatGroups)}
            SELECT f.kind, f.id
            FROM filtered f
            LEFT JOIN matched m ON m.kind = f.kind AND m.owner_id = f.id
            ORDER BY ${order}
            LIMIT ${limit}`);
        return rows.map((raw) => refRow.parse(raw));
    }

    async countFacets(filter: CatalogFilter): Promise<FacetsResult> {
        const { formatGroups } = await this.dictionaries.read();
        const flags = variantFlags(filter, formatGroups);
        const groupValues = sql.join(
            Object.entries(formatGroups).flatMap(([group, codes]) =>
                codes.map((code) => sql.fragment`(${group}::text, ${code}::text)`),
            ),
            sql.fragment`, `,
        );
        const rows = await this.pool.any(sql.unsafe`
            ${withFiltered(filter, formatGroups)},
            dims AS (
                SELECT 'total' AS dim, NULL::text AS value, count(*) AS cnt FROM filtered
                UNION ALL
                SELECT 'kind', kind, count(*) FROM filtered GROUP BY kind
                UNION ALL
                SELECT 'level', level_code, count(*) FROM filtered WHERE level_code IS NOT NULL GROUP BY level_code
                UNION ALL
                SELECT 'organisation', organisation, count(*) FROM filtered WHERE organisation IS NOT NULL GROUP BY organisation
                UNION ALL
                SELECT 'course_kind', course_kind_code, count(*) FROM filtered WHERE course_kind_code IS NOT NULL GROUP BY course_kind_code
                UNION ALL
                SELECT 'format_group', g.grp, count(DISTINCT v.owner_id)
                FROM filtered f
                JOIN variants v ON v.kind = f.kind AND v.owner_id = f.id
                JOIN (VALUES ${groupValues}) AS g(grp, code) ON g.code = v.format_code
                WHERE ${flags.format} AND ${flags.base} AND ${flags.price}
                GROUP BY g.grp
            ),
            ranked AS (
                SELECT dim, value, cnt,
                       row_number() OVER (PARTITION BY dim ORDER BY cnt DESC, value) AS rn
                FROM dims
            )
            SELECT dim, value, cnt FROM ranked
            WHERE dim = 'total' OR rn <= ${FACET_LIMIT}
            ORDER BY dim, cnt DESC, value`);
        const facets: Record<keyof Facets, FacetValue[]> = {
            kind: [],
            level: [],
            formatGroup: [],
            organisation: [],
            courseKind: [],
        };
        let total = 0;
        for (const raw of rows) {
            const row = facetRow.parse(raw);
            if (row.dim === 'total') {
                total = row.cnt;
                continue;
            }
            const key = FACET_DIMS[row.dim as keyof typeof FACET_DIMS];
            if (row.value !== null) facets[key].push({ value: row.value, count: row.cnt });
        }
        return { total, facets };
    }

    async loadCards(refs: readonly CandidateRef[], filter: CatalogFilter): Promise<CardData[]> {
        if (refs.length === 0) return [];
        const { formatGroups } = await this.dictionaries.read();
        const rows = await this.pool.any(sql.unsafe`
            ${withFiltered(filter, formatGroups)}
            SELECT r.kind, r.id, x.source_id, x.title, x.subtitle, x.organisation,
                   m.formats, m.format_items, x.level_code, m.min_price, m.max_price, d.summary,
                   x.level_name, x.has_government_support, x.direction, x.direction_code,
                   x.specialization, x.profile, x.qualification_diploma, x.program_notes,
                   m.durations, m.base_names, m.offer_notes_list
            FROM unnest(${sql.array(
                refs.map((ref) => ref.kind),
                'text',
            )}, ${sql.array(
                refs.map((ref) => ref.id),
                'uuid',
            )}) AS r(kind, id)
            JOIN (
                SELECT 'program'::text AS kind, p.id, p.source_id,
                       concat_ws(' — ', nullif(btrim(p.direction), ''), nullif(btrim(p.profile), '')) AS title,
                       concat_ws(' · ', pl.name, nullif(btrim(p.direction_code), '')) AS subtitle,
                       o.name AS organisation, NULL::int AS hours_hint,
                       pl.name AS level_name, pl.code AS level_code, p.has_government_support, p.direction, p.direction_code,
                       p.specialization, p.profile, p.qualification_diploma, p.notes AS program_notes
                FROM programs p
                LEFT JOIN organisation o ON o.id = p.organization_id
                LEFT JOIN program_levels pl ON pl.id = p.program_level_id
                UNION ALL
                SELECT 'course'::text, c.id, c.source_id, c.name,
                       concat_ws(' · ', ck.name, (SELECT min(mm.min_hours)::text || ' ч' FROM matched mm
                                                   WHERE mm.kind = 'course' AND mm.owner_id = c.id)),
                       o.name, NULL::int,
                       NULL::text, NULL::text, NULL::boolean, NULL::text, NULL::text,
                       NULL::text, NULL::text, NULL::text, NULL::text
                FROM courses c
                LEFT JOIN organisation o ON o.id = c.organization_id
                LEFT JOIN course_kinds ck ON ck.id = c.course_kind_id
            ) x ON x.kind = r.kind AND x.id = r.id
            LEFT JOIN matched m ON m.kind = r.kind AND m.owner_id = r.id
            LEFT JOIN search_documents d ON d.owner_type = r.kind AND d.owner_id = r.id`);
        const byKey = new Map<string, z.infer<typeof cardRow>>();
        for (const raw of rows) {
            const row = cardRow.parse(raw);
            byKey.set(`${row.kind}:${row.id}`, row);
        }
        const cards: CardData[] = [];
        for (const ref of refs) {
            const row = byKey.get(`${ref.kind}:${ref.id}`);
            if (row === undefined) continue;
            cards.push({
                kind: row.kind,
                id: row.id,
                sourceId: row.source_id,
                title: row.title ?? '',
                subtitle: row.subtitle ?? '',
                organisation: row.organisation,
                formats: row.formats ?? [],
                formatItems: (row.format_items ?? []).map((item) => ({
                    code: item.code ?? '',
                    name: item.name,
                })),
                levelCode: row.level_code,
                priceMin: row.min_price,
                priceMax: row.max_price,
                summary: row.summary ?? '',
                ...(row.kind === 'program'
                    ? {
                          details: {
                              level: row.level_name,
                              governmentSupport: row.has_government_support,
                              direction: row.direction,
                              directionCode: row.direction_code,
                              specialization: row.specialization,
                              profile: row.profile,
                              qualificationDiploma: row.qualification_diploma,
                              notes: row.program_notes,
                              durations: row.durations,
                              admissionBases: row.base_names,
                              offerNotes: row.offer_notes_list,
                          },
                      }
                    : {}),
            });
        }
        return cards;
    }

    async listOrganisationNames(): Promise<string[]> {
        const rows = await this.pool.any(
            sql.unsafe`SELECT name FROM organisation WHERE name IS NOT NULL ORDER BY name`,
        );
        return rows.map((row) => z.object({ name: z.string() }).parse(row).name);
    }

    async countRelaxHints(filter: CatalogFilter): Promise<RelaxHints> {
        const { formatGroups } = await this.dictionaries.read();
        const flags = variantFlags(filter, formatGroups);
        const entity = entityPredicates(filter);
        const { organisation, level, governmentSupport, courseKind } = filter.entity;
        const given = {
            organisation: organisation !== undefined,
            level: level !== undefined,
            governmentSupport: governmentSupport !== undefined,
            courseKind: courseKind !== undefined,
            ...flags.given,
        };
        const variantGiven = [given.format, given.base, given.price].filter(Boolean).length;
        const variantAgg = (
            programKind: 'program' | 'course',
            ownerId: FragmentSqlToken,
        ): FragmentSqlToken => sql.fragment`
            SELECT coalesce(bool_or(${flags.format} AND ${flags.base} AND ${flags.price}), false) AS v_all,
                   coalesce(bool_or(${flags.base} AND ${flags.price}), false) AS v_nofmt,
                   coalesce(bool_or(${flags.format} AND ${flags.price}), false) AS v_nobase,
                   coalesce(bool_or(${flags.format} AND ${flags.base}), false) AS v_noprice,
                   coalesce(bool_or(v.format_id IS NULL AND ${flags.base} AND ${flags.price}), false) AS v_fmtnull
            FROM variants v WHERE v.kind = ${programKind} AND v.owner_id = ${ownerId}`;
        const parts: FragmentSqlToken[] = [];
        if (includesProgram(filter)) {
            parts.push(sql.fragment`
                SELECT 'program'::text AS kind,
                       ${entity.organisation} AS org_ok, ${entity.level} AS level_ok,
                       ${entity.governmentSupport} AS gov_ok, true AS ck_ok,
                       (o.id IS NULL) AS org_null, (p.program_level_id IS NULL) AS level_null,
                       false AS ck_null, vf.*
                FROM programs p
                LEFT JOIN organisation o ON o.id = p.organization_id
                LEFT JOIN program_levels pl ON pl.id = p.program_level_id
                LEFT JOIN LATERAL (${variantAgg('program', sql.fragment`p.id`)}) vf ON true
                WHERE p.source_id IS NOT NULL`);
        }
        if (includesCourse(filter)) {
            parts.push(sql.fragment`
                SELECT 'course'::text AS kind,
                       ${entity.organisation} AS org_ok, true AS level_ok, true AS gov_ok,
                       ${entity.courseKind} AS ck_ok,
                       (o.id IS NULL) AS org_null, false AS level_null,
                       (c.course_kind_id IS NULL) AS ck_null, vf.*
                FROM courses c
                LEFT JOIN organisation o ON o.id = c.organization_id
                LEFT JOIN course_kinds ck ON ck.id = c.course_kind_id
                LEFT JOIN LATERAL (${variantAgg('course', sql.fragment`c.id`)}) vf ON true
                WHERE c.source_id IS NOT NULL`);
        }

        // Условия - списки имён колонок CTE `rec` (соединяются через AND); пустой список = true.
        const vAll = variantGiven === 0 ? [] : ['v_all'];
        const vWithout = (column: string): string[] => (variantGiven <= 1 ? [] : [column]);
        const entityFlags = {
            organisation: 'org_ok',
            level: 'level_ok',
            governmentSupport: 'gov_ok',
            courseKind: 'ck_ok',
        } as const;
        const entityKeys = Object.keys(entityFlags) as (keyof typeof entityFlags)[];
        const entityOthers = (skip: keyof typeof entityFlags | null): string[] =>
            entityKeys.filter((key) => key !== skip).map((key) => entityFlags[key]);

        const columns: {
            name: string;
            expr: string[];
            key: string;
            group: 'without' | 'unknown';
        }[] = [];
        const add = (key: string, without: string[], unknown: string[] | null): void => {
            columns.push({ name: `wf_${key}`, expr: without, key, group: 'without' });
            if (unknown !== null)
                columns.push({ name: `uv_${key}`, expr: unknown, key, group: 'unknown' });
        };
        if (given.organisation) {
            const others = [...entityOthers('organisation'), ...vAll];
            add('organisation', others, ['org_null', ...others]);
        }
        if (given.level) {
            const others = [...entityOthers('level'), ...vAll];
            add('level', others, ['level_null', ...others]);
        }
        if (given.governmentSupport) {
            add('government_support', [...entityOthers('governmentSupport'), ...vAll], null);
        }
        if (given.courseKind) {
            const others = [...entityOthers('courseKind'), ...vAll];
            add('course_kind', others, ['ck_null', ...others]);
        }
        if (given.format) {
            add(
                'format_group',
                [...entityOthers(null), ...vWithout('v_nofmt')],
                [...entityOthers(null), 'v_fmtnull'],
            );
        }
        if (given.base) {
            add('admission_base', [...entityOthers(null), ...vWithout('v_nobase')], null);
        }
        if (given.price) {
            add('price_max', [...entityOthers(null), ...vWithout('v_noprice')], null);
        }
        const hints: RelaxHints = { withoutFilter: {}, unknownValues: {} };
        if (columns.length === 0) return hints;

        const selectList = sql.join(
            columns.map(
                (column) =>
                    sql.fragment`count(*) FILTER (WHERE ${conjunction(column.expr)}) AS ${sql.identifier([column.name])}`,
            ),
            sql.fragment`, `,
        );
        const rows = await this.pool.any(sql.unsafe`
            WITH ${VARIANTS_CTE},
            rec AS (${sql.join(parts, sql.fragment` UNION ALL `)})
            SELECT ${selectList} FROM rec`);
        const row = z.record(z.string(), z.coerce.number()).parse(rows[0]);
        const withoutFilter: Record<string, number> = {};
        const unknownValues: Record<string, number> = {};
        for (const column of columns) {
            (column.group === 'without' ? withoutFilter : unknownValues)[column.key] =
                row[column.name];
        }
        return { withoutFilter, unknownValues };
    }
}
