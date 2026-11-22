import { sql, type FragmentSqlToken } from 'slonik';
import type { Dimension, Measure } from '../../../domain/analytics/dimensions';

/**
 * Каталог SQL-выражений аналитики звонков: whitelist измерений и показателей.
 * Выбор идёт только по enum-ключам словарей; идентификаторы агента (id метрики/тега, строки
 * фильтров) попадают в SQL лишь параметрами, но не как идентификаторы или куски текста.
 *
 * Псевдонимы в запросе: `c` - vocal_ai_calls, `p` - vocal_ai_projects, `ms` - оценка метрики
 * звонка, `m` - метрика, `mg` - группа метрик, `ct`/`tv` - значение тега звонка, `d` - отдел.
 * Измерения и показатели перечисляют нужные JOIN-ы (`joins`); потребитель собирает их через
 * `joinsFor`. Звонки всегда считаются `count(DISTINCT c.call_id)`: JOIN-ы метрик/тегов
 * размножают строки, поэтому звонковые показатели (балл, длительность) при таких JOIN-ах
 * потребитель обязан считать по подзапросу звонков, а не по размноженным строкам.
 * Подпись измерения - необязательно агрегатная: потребитель группирует по ключу и берёт
 * `min(label)`.
 */

export type JoinId = 'project' | 'metricScores' | 'metricGroup' | 'tag' | 'department';

const JOIN_ORDER: readonly JoinId[] = [
    'project',
    'metricScores',
    'metricGroup',
    'tag',
    'department',
];

export type PeriodBasis = 'created' | 'completed' | 'scored';

export interface OrgMapping {
    /** Email сотрудников в нижнем регистре; параллельно с departmentIds. */
    emails: readonly string[];
    departmentIds: readonly string[];
}

export interface CatalogContext {
    /** По какой дате строится время; по умолчанию создание звонка. */
    periodBasis?: PeriodBasis;
    /** Выбранный тег (для измерения `tag`). */
    tagId?: number;
    /** Снимок оргструктуры (для измерения `department`). */
    org?: OrgMapping;
}

export interface DimensionSql {
    key: FragmentSqlToken;
    label: FragmentSqlToken;
    joins: readonly JoinId[];
}

export interface MeasureContext {
    /** Звонки группы без учёта тега: знаменатель `tag_share`. */
    groupCalls?: FragmentSqlToken;
}

export interface MeasureSql {
    expr: FragmentSqlToken;
    joins: readonly JoinId[];
}

const PERIOD_COLUMN: Record<PeriodBasis, FragmentSqlToken> = {
    created: sql.fragment`c.call_created_at`,
    completed: sql.fragment`c.call_completed_at`,
    scored: sql.fragment`c.scored_at`,
};

/** `EmployeeKey` в SQL: managerExternalId (lower) или `name:<фио lower, ё->е>`. */
export const EMPLOYEE_KEY_SQL = sql.fragment`COALESCE(
    lower(NULLIF(btrim(c.manager_external_id), '')),
    'name:' || lower(replace(NULLIF(btrim(c.manager), ''), 'ё', 'е'))
)`;

/** Балл звонка в процентах. */
export const CALL_SCORE_PCT_SQL = sql.fragment`(c.total_score / NULLIF(c.max_score, 0) * 100)`;

/**
 * Проблемный звонок по правилу проекта: только SCORE_BELOW + PERCENT с порогом, иначе NULL
 * (правило не вычисляется или балл неизвестен).
 */
export const PROBLEM_CALL_SQL = sql.fragment`(CASE
    WHEN p.problem_call_mode = 'SCORE_BELOW'
         AND p.problem_call_unit = 'PERCENT'
         AND p.problem_call_threshold IS NOT NULL
         AND c.total_score IS NOT NULL
         AND c.max_score > 0
    THEN (c.total_score / c.max_score * 100 < p.problem_call_threshold)
END)`;

/** Процент выполнения метрики (штрафные метрики с отрицательным min_score - тоже). */
export const METRIC_PCT_SQL = sql.fragment`((ms.score_value - m.min_score) / NULLIF(ms.max_score - m.min_score, 0) * 100)`;

const NO_DEPARTMENT_LABEL = 'Без отдела';
const NO_TAG_LABEL = 'Нет значения';
const NOT_SET_LABEL = 'Не указано';

const fieldDimension = (column: FragmentSqlToken): DimensionSql => ({
    key: column,
    label: sql.fragment`COALESCE(${column}, ${NOT_SET_LABEL}::text)`,
    joins: [],
});

const timeDimension = (unit: 'day' | 'week' | 'month', ctx: CatalogContext): DimensionSql => {
    const column = PERIOD_COLUMN[ctx.periodBasis ?? 'created'];
    const key =
        unit === 'day'
            ? sql.fragment`date_trunc('day', ${column} AT TIME ZONE 'Europe/Moscow')`
            : unit === 'week'
              ? sql.fragment`date_trunc('week', ${column} AT TIME ZONE 'Europe/Moscow')`
              : sql.fragment`date_trunc('month', ${column} AT TIME ZONE 'Europe/Moscow')`;
    return { key, label: sql.fragment`to_char(${key}, 'YYYY-MM-DD')`, joins: [] };
};

export const DIMENSIONS: Record<Dimension, (ctx: CatalogContext) => DimensionSql> = {
    employee: () => ({
        key: EMPLOYEE_KEY_SQL,
        label: sql.fragment`COALESCE(NULLIF(btrim(c.manager), ''), ${EMPLOYEE_KEY_SQL})`,
        joins: [],
    }),
    department: (ctx) => {
        if (ctx.org === undefined) {
            throw new Error('Dimension department requires the org snapshot');
        }
        return {
            key: sql.fragment`d.department_id`,
            label: sql.fragment`COALESCE(d.department_id, ${NO_DEPARTMENT_LABEL}::text)`,
            joins: ['department'],
        };
    },
    project: () => ({
        key: sql.fragment`p.project_id`,
        label: sql.fragment`p.title`,
        joins: ['project'],
    }),
    day: (ctx) => timeDimension('day', ctx),
    week: (ctx) => timeDimension('week', ctx),
    month: (ctx) => timeDimension('month', ctx),
    call_type: () => fieldDimension(sql.fragment`c.call_type`),
    field1: () => fieldDimension(sql.fragment`c.field1`),
    field2: () => fieldDimension(sql.fragment`c.field2`),
    field3: () => fieldDimension(sql.fragment`c.field3`),
    field4: () => fieldDimension(sql.fragment`c.field4`),
    field5: () => fieldDimension(sql.fragment`c.field5`),
    field6: () => fieldDimension(sql.fragment`c.field6`),
    fieldAi: () => fieldDimension(sql.fragment`c.field_ai`),
    metric: () => ({
        key: sql.fragment`ms.metric_id`,
        label: sql.fragment`m.title`,
        joins: ['project', 'metricScores'],
    }),
    metric_group: () => ({
        key: sql.fragment`m.group_id`,
        label: sql.fragment`COALESCE(mg.name, ${NOT_SET_LABEL}::text)`,
        joins: ['metricScores', 'metricGroup'],
    }),
    tag: (ctx) => {
        if (ctx.tagId === undefined) {
            throw new Error('Dimension tag requires tagId');
        }
        return {
            key: sql.fragment`tv.tag_value_id`,
            label: sql.fragment`COALESCE(tv.value, ${NO_TAG_LABEL}::text)`,
            joins: ['tag'],
        };
    },
};

/** JOIN-ы каталога; порядок задаёт `joinsFor`. */
const JOINS: Record<JoinId, (ctx: CatalogContext) => FragmentSqlToken> = {
    project: () => sql.fragment`JOIN vocal_ai_projects p ON p.project_id = c.project_id`,
    metricScores: () => sql.fragment`JOIN vocal_ai_call_metric_scores ms ON ms.call_id = c.call_id
JOIN vocal_ai_metrics m ON m.metric_id = ms.metric_id`,
    metricGroup: () =>
        sql.fragment`LEFT JOIN vocal_ai_metric_groups mg ON mg.group_id = m.group_id`,
    // Строки по значениям выбранного тега; звонок без значения даёт одну строку с tv = NULL.
    tag: (ctx) => {
        if (ctx.tagId === undefined) {
            throw new Error('Join tag requires tagId');
        }
        return sql.fragment`LEFT JOIN (
    vocal_ai_call_tags ct
    JOIN vocal_ai_tag_values tv ON tv.tag_value_id = ct.tag_value_id AND tv.tag_id = ${ctx.tagId}
) ON ct.call_id = c.call_id`;
    },
    // Нет сопоставления email -> отдел: d.department_id = NULL («без отдела»).
    department: (ctx) => {
        if (ctx.org === undefined) {
            throw new Error('Join department requires the org snapshot');
        }
        return sql.fragment`LEFT JOIN unnest(
    ${sql.array([...ctx.org.emails], 'text')}::text[],
    ${sql.array([...ctx.org.departmentIds], 'text')}::text[]
) AS d(email, department_id) ON d.email = ${EMPLOYEE_KEY_SQL}`;
    },
};

/** Уникальные JOIN-ы в безопасном порядке (project -> metrics -> group -> tag -> department). */
export function joinsFor(ids: readonly JoinId[], ctx: CatalogContext): FragmentSqlToken[] {
    const wanted = new Set(ids);
    if (wanted.has('metricGroup')) {
        wanted.add('metricScores');
    }
    return JOIN_ORDER.filter((id) => wanted.has(id)).map((id) => JOINS[id](ctx));
}

const callsCount = sql.fragment`count(DISTINCT c.call_id)`;
const notException = sql.fragment`FILTER (WHERE NOT ms.is_exception)`;

export const MEASURES: Record<Measure, (ctx: MeasureContext) => MeasureSql> = {
    calls: () => ({ expr: callsCount, joins: [] }),
    avg_score_pct: () => ({ expr: sql.fragment`avg(${CALL_SCORE_PCT_SQL})`, joins: [] }),
    min_score_pct: () => ({ expr: sql.fragment`min(${CALL_SCORE_PCT_SQL})`, joins: [] }),
    max_score_pct: () => ({ expr: sql.fragment`max(${CALL_SCORE_PCT_SQL})`, joins: [] }),
    // Доля проблемных, %: avg(problem::int) по звонкам с известным признаком; NULL без правила.
    problem_share: () => ({
        expr: sql.fragment`avg((${PROBLEM_CALL_SQL})::int) * 100`,
        joins: ['project'],
    }),
    avg_duration: () => ({ expr: sql.fragment`avg(c.duration_seconds)`, joins: [] }),
    sum_duration: () => ({ expr: sql.fragment`sum(c.duration_seconds)`, joins: [] }),
    // Показатели метрики: исключения не входят в средние и считаются отдельно.
    metric_avg_score: () => ({
        expr: sql.fragment`avg(ms.score_value) ${notException}`,
        joins: ['metricScores'],
    }),
    metric_avg_pct: () => ({
        expr: sql.fragment`avg(${METRIC_PCT_SQL}) ${notException}`,
        joins: ['metricScores'],
    }),
    // «Не выполнена»: score_value < max_score (снимок в оценке) и не исключение.
    metric_fail_share: () => ({
        expr: sql.fragment`avg((ms.score_value < ms.max_score)::int) ${notException} * 100`,
        joins: ['metricScores'],
    }),
    exceptions: () => ({
        expr: sql.fragment`count(*) FILTER (WHERE ms.is_exception)`,
        joins: ['metricScores'],
    }),
    exceptions_share: () => ({
        expr: sql.fragment`count(*) FILTER (WHERE ms.is_exception)::float8 / NULLIF(count(*), 0) * 100`,
        joins: ['metricScores'],
    }),
    // Доля тега, %: звонки со значением / звонки группы (знаменатель передаёт потребитель).
    tag_share: (ctx) => {
        if (ctx.groupCalls === undefined) {
            throw new Error('Measure tag_share requires groupCalls');
        }
        return {
            expr: sql.fragment`count(DISTINCT c.call_id) FILTER (WHERE tv.tag_value_id IS NOT NULL)::float8 / NULLIF(${ctx.groupCalls}, 0) * 100`,
            joins: ['tag'],
        };
    },
};

/**
 * Признак «сумма долей тега может превышать 100%»: у выбранного тега есть звонок
 * с несколькими значениями (множественный выбор).
 */
export const tagSharesMayExceed100 = (tagId: number): FragmentSqlToken => sql.fragment`EXISTS (
    SELECT 1
    FROM vocal_ai_call_tags mct
    JOIN vocal_ai_tag_values mtv ON mtv.tag_value_id = mct.tag_value_id AND mtv.tag_id = ${tagId}
    GROUP BY mct.call_id
    HAVING count(*) > 1
)`;
