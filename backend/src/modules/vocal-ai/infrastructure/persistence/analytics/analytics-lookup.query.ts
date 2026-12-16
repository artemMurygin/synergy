import { sql, type CommonQueryMethods, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import type {
    EmployeeCandidate,
    LookupItem,
    LookupKind,
    MetricCandidate,
} from '../../../domain/analytics/analytics-results';

const EMPLOYEE_ROW = z.object({
    key: z.string(),
    full_name: z.string().nullable(),
    manager_id: z.string().nullable(),
    projects: z.array(z.string()),
    calls: z.number(),
});

const LOOKUP_ROW = z.object({
    id: z.string(),
    name: z.string(),
    extra: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).nullable(),
});

const normalize = (value: string): string =>
    value.trim().toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ');

const escapeLike = (token: string): string => token.replace(/[\\%_]/g, (m) => `\\${m}`);

const tokensOf = (query: string): string[] =>
    normalize(query)
        .split(' ')
        .filter((t) => t !== '');

/** Нормализованное значение колонки для сравнения: lower, ё -> е. */
const norm = (column: FragmentSqlToken): FragmentSqlToken =>
    sql.fragment`replace(lower(${column}), 'ё', 'е')`;

/** Совпадение значения колонки со всеми токенами запроса (ILIKE, ё/е без различия). */
function allTokens(column: FragmentSqlToken, tokens: string[]): FragmentSqlToken {
    return sql.fragment`(${sql.join(
        tokens.map((t) => sql.fragment`${norm(column)} LIKE ${`%${escapeLike(t)}%`}`),
        sql.fragment` AND `,
    )})`;
}

/** Ключ сотрудника, как `EmployeeKey.fromCall`: email lower-case либо `name:<фио lower, ё->е>`. */
const EMPLOYEE_KEY = sql.fragment`COALESCE(
    NULLIF(lower(btrim(c.manager_external_id)), ''),
    'name:' || replace(lower(btrim(c.manager)), 'ё', 'е'))`;

/**
 * Поиск сотрудников по звонкам: точное совпадение ФИО/email без учёта регистра и ё/е,
 * иначе все токены запроса через ILIKE в ФИО или email. Тёзки (разные ключи) - отдельные кандидаты.
 */
export async function findEmployees(
    connection: CommonQueryMethods,
    query: string,
    limit: number,
): Promise<EmployeeCandidate[]> {
    const tokens = tokensOf(query);
    if (tokens.length === 0) return [];
    const normalized = tokens.join(' ');

    const run = async (match: FragmentSqlToken): Promise<readonly z.infer<typeof EMPLOYEE_ROW>[]> =>
        connection.any(
            sql.type(EMPLOYEE_ROW)`
                SELECT ${EMPLOYEE_KEY} AS key,
                       max(c.manager) AS full_name,
                       max(lower(btrim(c.manager_external_id))) AS manager_id,
                       array_agg(DISTINCT COALESCE(p.title, c.project_id)
                                 ORDER BY COALESCE(p.title, c.project_id)) AS projects,
                       count(*)::int AS calls
                FROM vocal_ai_calls c
                LEFT JOIN vocal_ai_projects p ON p.project_id = c.project_id
                WHERE (c.manager IS NOT NULL AND btrim(c.manager) <> '')
                   OR (c.manager_external_id IS NOT NULL AND btrim(c.manager_external_id) <> '')
                GROUP BY 1
                HAVING bool_or(${match})
                ORDER BY calls DESC, key
                LIMIT ${limit}`,
        );

    const exactMatch = sql.fragment`(
        regexp_replace(${norm(sql.fragment`btrim(COALESCE(c.manager, ''))`)}, '\\s+', ' ', 'g') = ${normalized}
        OR lower(btrim(COALESCE(c.manager_external_id, ''))) = ${normalized})`;
    let rows = await run(exactMatch);
    if (rows.length === 0) {
        const fuzzy = sql.fragment`${allTokens(
            sql.fragment`COALESCE(c.manager, '') || ' ' || COALESCE(c.manager_external_id, '')`,
            tokens,
        )}`;
        rows = await run(fuzzy);
    }
    return rows.map((r) => ({
        key: r.key,
        fullName: r.full_name ?? r.manager_id ?? r.key,
        managerId: r.manager_id !== null && r.manager_id !== '' ? r.manager_id : null,
        projects: [...r.projects],
        calls: r.calls,
    }));
}

/** Какие из ключей (email lower-case) встречаются в звонках (проекта projectId, если задан); порядок как во входном списке. */
export async function knownEmployeeKeys(
    connection: CommonQueryMethods,
    keys: readonly string[],
    projectId?: string,
): Promise<string[]> {
    if (keys.length === 0) return [];
    const rows = await connection.any(
        sql.type(z.object({ key: z.string() }))`
            SELECT DISTINCT ${EMPLOYEE_KEY} AS key
            FROM vocal_ai_calls c
            WHERE ${EMPLOYEE_KEY} = ANY(${sql.array([...keys], 'text')})
              ${projectId === undefined ? sql.fragment`` : sql.fragment`AND c.project_id = ${projectId}`}`,
    );
    const found = new Set(rows.map((r) => r.key));
    return keys.filter((key) => found.has(key));
}

type ReferenceKind = Exclude<LookupKind, 'employee' | 'department' | 'metric'>;

/** Совпадение по точному id справочника либо по всем токенам названия (id берёт ResolveCallFilterUseCase). */
function byIdOrTokens(
    idColumn: FragmentSqlToken,
    column: FragmentSqlToken,
    query: string,
    tokens: string[],
): FragmentSqlToken {
    return sql.fragment`(${idColumn}::text = ${query.trim()} OR ${allTokens(column, tokens)})`;
}

/**
 * Поиск по справочникам: группы метрик, теги (значения тегов), типы саммари,
 * подписи полей подключения проекта, проекты. Все токены запроса через ILIKE; `projectId` сужает область.
 */
export async function lookupReference(
    connection: CommonQueryMethods,
    kind: ReferenceKind,
    query: string,
    projectId: string | undefined,
    limit: number,
): Promise<LookupItem[]> {
    const tokens = tokensOf(query);
    const max = Math.min(limit, 20);
    if (tokens.length === 0) return [];
    const inProject = (column: FragmentSqlToken): FragmentSqlToken =>
        projectId === undefined ? sql.fragment`TRUE` : sql.fragment`${column} = ${projectId}`;

    let statement;
    switch (kind) {
        case 'metric_group':
            statement = sql.type(LOOKUP_ROW)`
                SELECT g.group_id::text AS id, g.name AS name,
                       jsonb_build_object('projectId', g.project_id) AS extra
                FROM vocal_ai_metric_groups g
                WHERE ${byIdOrTokens(sql.fragment`g.group_id`, sql.fragment`g.name`, query, tokens)} AND ${inProject(sql.fragment`g.project_id`)}
                ORDER BY g.name, g.group_id LIMIT ${max}`;
            break;
        case 'tag':
            statement = sql.type(LOOKUP_ROW)`
                SELECT v.tag_value_id::text AS id, v.value AS name,
                       jsonb_build_object('tagId', t.tag_id, 'tag', t.title,
                                          'projectId', t.project_id) AS extra
                FROM vocal_ai_tag_values v
                JOIN vocal_ai_tags t ON t.tag_id = v.tag_id
                WHERE ${byIdOrTokens(sql.fragment`v.tag_value_id`, sql.fragment`v.value || ' ' || t.title`, query, tokens)}
                  AND ${inProject(sql.fragment`t.project_id`)}
                ORDER BY t.title, v.position NULLS LAST, v.value LIMIT ${max}`;
            break;
        case 'summary_type':
            statement = sql.type(LOOKUP_ROW)`
                SELECT s.summary_type_id::text AS id, s.title AS name,
                       jsonb_build_object('projectId', s.project_id) AS extra
                FROM vocal_ai_summary_types s
                WHERE ${byIdOrTokens(sql.fragment`s.summary_type_id`, sql.fragment`s.title`, query, tokens)}
                  AND (${projectId === undefined ? sql.fragment`TRUE` : sql.fragment`s.project_id IS NULL OR s.project_id = ${projectId}`})
                ORDER BY s.title, s.summary_type_id LIMIT ${max}`;
            break;
        case 'field':
            statement = sql.type(LOOKUP_ROW)`
                SELECT f.id, f.title AS name,
                       jsonb_build_object('projectId', p.project_id) AS extra
                FROM vocal_ai_projects p
                CROSS JOIN LATERAL (VALUES
                    ('field1', p.connection_field1_title),
                    ('field2', p.connection_field2_title),
                    ('field3', p.connection_field3_title),
                    ('field4', p.connection_field4_title),
                    ('field5', p.connection_field5_title),
                    ('field6', p.connection_field6_title),
                    ('fieldAi', p.connection_field_ai_title)) AS f(id, title)
                WHERE f.title IS NOT NULL AND ${allTokens(sql.fragment`f.title`, tokens)}
                  AND ${inProject(sql.fragment`p.project_id`)}
                ORDER BY f.title, p.project_id, f.id LIMIT ${max}`;
            break;
        case 'project':
            statement = sql.type(LOOKUP_ROW)`
                SELECT p.project_id AS id, p.title AS name,
                       jsonb_build_object('calls', (SELECT count(*)::int FROM vocal_ai_calls c
                                                    WHERE c.project_id = p.project_id)) AS extra
                FROM vocal_ai_projects p
                WHERE ${allTokens(sql.fragment`p.title || ' ' || p.project_id`, tokens)}
                  AND ${inProject(sql.fragment`p.project_id`)}
                ORDER BY p.title, p.project_id LIMIT ${max}`;
            break;
    }
    const rows = await connection.any(statement);
    return rows.map((r) => ({
        id: r.id,
        name: r.name,
        kind,
        ...(r.extra === null ? {} : { extra: r.extra }),
    }));
}

/** Окно кандидатов-метрик, которое SQL отдаёт на ранжирование в домене. */
export const METRIC_CANDIDATES_LIMIT = 200;

const METRIC_ROW = z.object({
    metric_id: z.string(),
    title: z.string(),
    project_id: z.string(),
    project_title: z.string().nullable(),
    group_id: z.string().nullable(),
    scores: z.number(),
});

/**
 * Кандидаты-метрики для ранжирования: совпадение по id либо по токенам названия
 * (`all` - все через AND, `any` - любой через OR). Окно по `scores DESC`, чтобы при переполнении
 * не терялись метрики с оценками; точный порядок задаёт `rankMetricCandidates`.
 */
export async function findMetricCandidates(
    connection: CommonQueryMethods,
    query: string,
    projectId: string | undefined,
    match: 'all' | 'any',
    limit: number,
): Promise<MetricCandidate[]> {
    const tokens = tokensOf(query);
    if (tokens.length === 0) return [];
    const title = sql.fragment`replace(lower(m.title), 'ё', 'е')`;
    const likes = tokens.map((t) => sql.fragment`${title} LIKE ${`%${escapeLike(t)}%`}`);
    const byTitle = sql.fragment`(${sql.join(likes, match === 'all' ? sql.fragment` AND ` : sql.fragment` OR `)})`;
    const rows = await connection.any(
        sql.type(METRIC_ROW)`
            SELECT m.metric_id::text AS metric_id, m.title, m.project_id,
                   p.title AS project_title, m.group_id::text AS group_id,
                   (SELECT count(*)::int FROM vocal_ai_call_metric_scores s
                    WHERE s.metric_id = m.metric_id) AS scores
            FROM vocal_ai_metrics m
            LEFT JOIN vocal_ai_projects p ON p.project_id = m.project_id
            WHERE (m.metric_id::text = ${query.trim()} OR ${byTitle})
              AND ${projectId === undefined ? sql.fragment`TRUE` : sql.fragment`m.project_id = ${projectId}`}
            ORDER BY scores DESC, m.metric_id
            LIMIT ${Math.min(limit, METRIC_CANDIDATES_LIMIT)}`,
    );
    return rows.map((r) => ({
        metricId: r.metric_id,
        title: r.title,
        projectId: r.project_id,
        projectTitle: r.project_title,
        groupId: r.group_id,
        scores: r.scores,
    }));
}
