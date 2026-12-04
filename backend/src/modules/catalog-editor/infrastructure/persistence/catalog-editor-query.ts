import { sql, type DatabasePool, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import { FORMAT_GROUP_CODES } from '../../../price-policy-rag/domain/search/format-groups';
import type { DictionaryKind } from '../../domain/dictionary-entry';
import type { EditImpact } from '../../domain/edit-impact';
import {
    CatalogEditorQueryPort,
    type CatalogRecordListQuery,
    type CatalogRecordPage,
    type CatalogRecordRow,
    type DictionaryEntryRow,
    type DictionaryRows,
    type ImpactEntity,
    type OrganisationRow,
    type QualificationProjectRow,
} from '../../domain/ports/catalog-editor-query.port';
import { DICTIONARY_KINDS } from '../../domain/dictionary-entry';
import { DICTIONARY_TABLES, referenceRows, usageIdParameter, usageRows } from './entity-usage-sql';
import { queryOne, queryRows } from './row-parse';
import { MARK_SELECT, markColumns, markJoin, toEntityMark } from './entity-mark-sql';

const count = z.coerce.number().int();
const nullableRubles = z.coerce.number().nullable();

const recordRow = z.object({
    source_id: z.string(),
    title: z.string(),
    subtitle: z.string().nullable(),
    organisation: z.string().nullable(),
    level_or_kind: z.string().nullable(),
    offers_count: count,
    min_price: nullableRubles,
    max_price: nullableRubles,
    updated_at: z.coerce.date().nullable(),
    updated_by: z.string().nullable(),
    version: count,
    total: count,
});

const organisationRow = z.object({
    id: z.string(),
    name: z.string(),
    notes: z.string().nullable(),
    programs_count: count,
    courses_count: count,
    ...markColumns,
});

const projectRow = z.object({
    id: z.string(),
    faculty: z.string().nullable(),
    name: z.string(),
    intro_speech: z.string().nullable(),
    price: nullableRubles,
    payment_options: z.string().nullable(),
    duration: z.string().nullable(),
    presentation: z.string().nullable(),
    curriculum: z.string().nullable(),
    brief: z.string().nullable(),
    notes: z.string().nullable(),
    programs_count: count,
    ...markColumns,
});

const dictionaryRow = z.object({
    id: count,
    code: z.string(),
    name: z.string(),
    sort_order: count,
    usage_count: count,
    groups: z.array(z.enum(FORMAT_GROUP_CODES)),
    ...markColumns,
});

const impactRow = z.object({ programs: count, courses: count });
const sourceIdRow = z.object({ source_id: z.string() });

/** Экранирование `%`, `_` и `!` для `ILIKE ... ESCAPE '!'`. */
function likePattern(q: string): string {
    return `%${q.replace(/[!%_]/g, (ch) => `!${ch}`)}%`;
}

const MARK_KEY_TYPES = { program: 'program', course: 'course' } as const;

/** Чтение редактора каталога: SQL к таблицам каталога живёт здесь (D1, D9). */
export class CatalogEditorQuery extends CatalogEditorQueryPort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    async list(query: CatalogRecordListQuery): Promise<CatalogRecordPage> {
        const offset = (query.page - 1) * query.pageSize;
        const rows = await queryRows(
            this.pool,
            recordRow,
            sql.unsafe`
            ${query.kind === 'program' ? PROGRAM_SELECT : COURSE_SELECT}
            WHERE ${sql.join(this.conditions(query), sql.fragment` AND `)}
            ORDER BY ${this.order(query)}
            LIMIT ${query.pageSize} OFFSET ${offset}
        `,
        );
        let total = rows[0]?.total ?? 0;
        if (rows.length === 0 && query.page > 1) {
            // Страница за пределами списка: окно count(*) пусто, число записей считаем отдельно.
            const counted = await queryOne(
                this.pool,
                z.object({ total: count }),
                sql.unsafe`
                SELECT count(*) AS total FROM (
                    ${query.kind === 'program' ? PROGRAM_SELECT : COURSE_SELECT}
                    WHERE ${sql.join(this.conditions(query), sql.fragment` AND `)}
                ) filtered
            `,
            );
            total = counted.total;
        }
        return {
            items: rows.map((r): CatalogRecordRow => ({
                sourceId: r.source_id,
                title: r.title,
                subtitle: r.subtitle,
                organisation: r.organisation,
                levelOrKind: r.level_or_kind,
                offersCount: r.offers_count,
                minPrice: r.min_price,
                maxPrice: r.max_price,
                updatedAt: r.updated_at,
                updatedBy: r.updated_by,
                version: r.version,
            })),
            total,
            page: query.page,
            pageSize: query.pageSize,
        };
    }

    private conditions(query: CatalogRecordListQuery): FragmentSqlToken[] {
        const isProgram = query.kind === 'program';
        const alias = isProgram ? sql.fragment`p` : sql.fragment`c`;
        const conditions: FragmentSqlToken[] = [sql.fragment`${alias}.source_id IS NOT NULL`];
        if (query.q !== undefined && query.q.trim() !== '') {
            const pattern = likePattern(query.q.trim());
            conditions.push(
                isProgram
                    ? sql.fragment`(
                        COALESCE(p.specialization, '') ILIKE ${pattern} ESCAPE '!'
                        OR p.source_id ILIKE ${pattern} ESCAPE '!'
                        OR COALESCE(p.direction, '') ILIKE ${pattern} ESCAPE '!'
                        OR COALESCE(p.profile, '') ILIKE ${pattern} ESCAPE '!')`
                    : sql.fragment`(
                        c.name ILIKE ${pattern} ESCAPE '!'
                        OR c.source_id ILIKE ${pattern} ESCAPE '!'
                        OR COALESCE(c.direction, '') ILIKE ${pattern} ESCAPE '!')`,
            );
        }
        if (isProgram && query.level !== undefined) {
            conditions.push(sql.fragment`l.code = ${query.level}`);
        }
        if (!isProgram && query.courseKind !== undefined) {
            conditions.push(sql.fragment`k.code = ${query.courseKind}`);
        }
        if (query.organisation !== undefined) {
            conditions.push(sql.fragment`${alias}.organization_id::text = ${query.organisation}`);
        }
        if (query.studyFormat !== undefined) {
            conditions.push(
                isProgram
                    ? sql.fragment`EXISTS (
                        SELECT 1 FROM program_offers fo JOIN study_formats sf ON sf.id = fo.study_format_id
                        WHERE fo.program_id = p.id AND sf.code = ${query.studyFormat})`
                    : sql.fragment`EXISTS (
                        SELECT 1 FROM course_offers fo JOIN study_formats sf ON sf.id = fo.study_format_id
                        WHERE fo.course_id = c.id AND sf.code = ${query.studyFormat})`,
            );
        }
        return conditions;
    }

    private order(query: CatalogRecordListQuery): FragmentSqlToken {
        const isProgram = query.kind === 'program';
        const sourceId = isProgram
            ? sql.fragment`p.source_id COLLATE "C"`
            : sql.fragment`c.source_id COLLATE "C"`;
        switch (query.sort) {
            case 'title':
                return sql.fragment`lower(${isProgram ? PROGRAM_TITLE : sql.fragment`c.name`}), ${sourceId}`;
            case 'updated_at':
                return sql.fragment`m.updated_at DESC NULLS LAST, ${sourceId}`;
            case 'source_id':
                return sourceId;
        }
    }

    async organisations(): Promise<readonly OrganisationRow[]> {
        const rows = await queryRows(
            this.pool,
            organisationRow,
            sql.unsafe`
            SELECT o.id, o.name, o.notes,
                   (SELECT count(*) FROM programs p WHERE p.organization_id = o.id) AS programs_count,
                   (SELECT count(*) FROM courses c WHERE c.organization_id = o.id) AS courses_count,
                   ${MARK_SELECT}
            FROM organisation o
            ${markJoin('organisation', sql.fragment`o.id::text`)}
            ORDER BY lower(o.name), o.id
        `,
        );
        return rows.map((r) => ({
            id: r.id,
            name: r.name,
            notes: r.notes,
            programsCount: r.programs_count,
            coursesCount: r.courses_count,
            mark: toEntityMark('organisation', r.id, r),
            updatedByLogin: r.updated_by_login,
        }));
    }

    async qualificationProjects(): Promise<readonly QualificationProjectRow[]> {
        const rows = await queryRows(
            this.pool,
            projectRow,
            sql.unsafe`
            SELECT q.id, q.faculty, q.name, q.intro_speech, q.price, q.payment_options, q.duration,
                   q.presentation, q.curriculum, q.brief, q.notes,
                   (SELECT count(*) FROM programs p WHERE p.qualification_project_id = q.id) AS programs_count,
                   ${MARK_SELECT}
            FROM qualification_project q
            ${markJoin('qualification_project', sql.fragment`q.id::text`)}
            ORDER BY lower(COALESCE(q.faculty, '')), lower(q.name), q.id
        `,
        );
        return rows.map((r) => ({
            id: r.id,
            faculty: r.faculty,
            name: r.name,
            intro: r.intro_speech,
            price: r.price,
            paymentOptions: r.payment_options,
            duration: r.duration,
            presentation: r.presentation,
            curriculum: r.curriculum,
            shortDescription: r.brief,
            notes: r.notes,
            programsCount: r.programs_count,
            mark: toEntityMark('qualification_project', r.id, r),
            updatedByLogin: r.updated_by_login,
        }));
    }

    async dictionaries(): Promise<DictionaryRows> {
        const entries = await Promise.all(
            DICTIONARY_KINDS.map(
                async (kind) =>
                    [kind, await this.dictionary(kind)] as [DictionaryKind, DictionaryEntryRow[]],
            ),
        );
        return Object.fromEntries(entries) as unknown as DictionaryRows;
    }

    private async dictionary(kind: DictionaryKind): Promise<DictionaryEntryRow[]> {
        const table = sql.identifier([DICTIONARY_TABLES[kind]]);
        const groups =
            kind === 'study_format'
                ? sql.fragment`COALESCE((SELECT array_agg(g.group_code ORDER BY g.group_code)
                    FROM study_format_groups g WHERE g.study_format_id = d.id), ARRAY[]::text[])`
                : sql.fragment`ARRAY[]::text[]`;
        const rows = await queryRows(
            this.pool,
            dictionaryRow,
            sql.unsafe`
            SELECT d.id, d.code, d.name, d.sort_order,
                   (SELECT count(*) FROM (${referenceRows(kind, sql.fragment`d.id`)}) usage) AS usage_count,
                   ${groups} AS groups,
                   ${MARK_SELECT}
            FROM ${table} d
            ${markJoin(kind, sql.fragment`d.id::text`)}
            ORDER BY d.sort_order, d.id
        `,
        );
        return rows.map((r) => ({
            id: r.id,
            code: r.code,
            name: r.name,
            sortOrder: r.sort_order,
            ...(kind === 'study_format' ? { groups: r.groups } : {}),
            usageCount: r.usage_count,
            mark: toEntityMark(kind, String(r.id), r),
            updatedByLogin: r.updated_by_login,
        }));
    }

    async impact(entity: ImpactEntity, id: string): Promise<EditImpact> {
        const parameter = usageIdParameter(entity, id);
        if (parameter === null) return { programs: 0, courses: 0 };
        return queryOne(
            this.pool,
            impactRow,
            sql.unsafe`
            SELECT count(*) FILTER (WHERE kind = 'program') AS programs,
                   count(*) FILTER (WHERE kind = 'course') AS courses
            FROM (${usageRows(entity, parameter)}) usage
        `,
        );
    }

    async sourceIdsUsing(entity: ImpactEntity, id: string): Promise<readonly string[]> {
        const parameter = usageIdParameter(entity, id);
        if (parameter === null) return [];
        const rows = await queryRows(
            this.pool,
            sourceIdRow,
            sql.unsafe`
            SELECT source_id FROM (${usageRows(entity, parameter)}) usage
            WHERE source_id IS NOT NULL
            ORDER BY source_id COLLATE "C"
        `,
        );
        return rows.map((r) => r.source_id);
    }
}

const PROGRAM_TITLE = sql.fragment`COALESCE(NULLIF(btrim(p.specialization), ''), NULLIF(btrim(p.direction), ''), p.source_id)`;

const PROGRAM_SELECT = sql.fragment`
    SELECT p.source_id,
           ${PROGRAM_TITLE} AS title,
           NULLIF(btrim(p.profile), '') AS subtitle,
           o.name AS organisation, l.code AS level_or_kind,
           COALESCE(a.offers_count, 0) AS offers_count, a.min_price, a.max_price,
           m.updated_at, au.login AS updated_by, COALESCE(m.version, 1) AS version,
           count(*) OVER () AS total
    FROM programs p
    LEFT JOIN organisation o ON o.id = p.organization_id
    LEFT JOIN program_levels l ON l.id = p.program_level_id
    LEFT JOIN LATERAL (
        SELECT count(DISTINCT po.id) AS offers_count, min(op.amount) AS min_price, max(op.amount) AS max_price
        FROM program_offers po LEFT JOIN offer_prices op ON op.offer_id = po.id
        WHERE po.program_id = p.id
    ) a ON true
    LEFT JOIN catalog_editor_marks m ON m.entity_type = ${MARK_KEY_TYPES.program} AND m.entity_key = p.source_id
    LEFT JOIN auth_users au ON au.id = m.updated_by
`;

const COURSE_SELECT = sql.fragment`
    SELECT c.source_id, c.name AS title, NULLIF(btrim(c.direction), '') AS subtitle, o.name AS organisation, k.code AS level_or_kind,
           COALESCE(a.offers_count, 0) AS offers_count, a.min_price, a.max_price,
           m.updated_at, au.login AS updated_by, COALESCE(m.version, 1) AS version,
           count(*) OVER () AS total
    FROM courses c
    LEFT JOIN organisation o ON o.id = c.organization_id
    LEFT JOIN course_kinds k ON k.id = c.course_kind_id
    LEFT JOIN LATERAL (
        SELECT count(DISTINCT co.id) AS offers_count, min(cp.amount) AS min_price, max(cp.amount) AS max_price
        FROM course_offers co LEFT JOIN course_prices cp ON cp.course_offer_id = co.id
        WHERE co.course_id = c.id
    ) a ON true
    LEFT JOIN catalog_editor_marks m ON m.entity_type = ${MARK_KEY_TYPES.course} AND m.entity_key = c.source_id
    LEFT JOIN auth_users au ON au.id = m.updated_by
`;
