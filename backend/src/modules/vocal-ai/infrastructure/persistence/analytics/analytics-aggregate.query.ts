import { sql, type CommonQueryMethods, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import type { AggregateRow } from '../../../domain/analytics/analytics-results';
import type { AggregationSpec } from '../../../domain/analytics/aggregation-spec.value-object';
import type { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import {
    isMetricMeasure,
    isTagMeasure,
    type Dimension,
    type Measure,
} from '../../../domain/analytics/dimensions';
import type { OrgSnapshot } from '../../../domain/analytics/org-snapshot';
import {
    DIMENSIONS,
    MEASURES,
    joinsFor,
    type CatalogContext,
    type DimensionSql,
    type JoinId,
    type MeasureSql,
} from './analytics-sql-catalog';
import { CallFilterSqlBuilder } from './call-filter-sql';

const rawRow = z.record(z.string(), z.unknown());

const TIME_DIMENSIONS: readonly Dimension[] = ['day', 'week', 'month'];
const CALL_LEVEL_MEASURES: readonly Measure[] = [
    'avg_score_pct',
    'min_score_pct',
    'max_score_pct',
    'problem_share',
    'avg_duration',
    'sum_duration',
];
const CALLS_COUNT = sql.fragment`count(DISTINCT c.call_id)`;
const NO_DEPARTMENT_LABEL = 'Без отдела';

const toNumber = (value: unknown): number | null =>
    value === null || value === undefined ? null : Number(value);
const toText = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const col = (prefix: string, index: number): string => prefix + String(index);
const SEPARATORS = {
    ', ': sql.fragment`, `,
    ' AND ': sql.fragment` AND `,
    ' ': sql.fragment` `,
} as const;
const joinList = (
    parts: readonly FragmentSqlToken[],
    separator: keyof typeof SEPARATORS,
): FragmentSqlToken =>
    parts.length === 0
        ? sql.fragment``
        : sql.fragment`${sql.join([...parts], SEPARATORS[separator])}`;

interface Plan {
    ctx: CatalogContext;
    dims: { name: Dimension; def: DimensionSql }[];
    measures: { name: Measure; def: MeasureSql }[];
    from: FragmentSqlToken;
    conditions: FragmentSqlToken[];
    groupBy: FragmentSqlToken[];
}

/** `metric_scores` для метрики из спеки; без метрики - все оценки. */
const metricCondition = (spec: AggregationSpec): FragmentSqlToken[] =>
    spec.metricIds.length === 0
        ? []
        : [sql.fragment`ms.metric_id = ANY(${sql.array(spec.metricIds, 'int8')})`];

/**
 * Серверная агрегация звонков: `groupBy` (до двух измерений), показатели, `having`, `sort`,
 * `limit`, `minCalls`. Возвращает строки страницы, итог по всему набору звонков и число строк
 * до `limit`. SQL собирается только из `CallFilterSqlBuilder` и whitelist `AnalyticsSqlCatalog`.
 */
export async function aggregateCalls(
    connection: CommonQueryMethods,
    filter: CallFilter,
    spec: AggregationSpec,
    org: OrgSnapshot | null,
): Promise<{ rows: AggregateRow[]; totals: AggregateRow; totalRows: number }> {
    if (spec.groupBy.includes('department') && org === null) {
        throw new ArgumentInvalidError(
            'Группировка по отделу требует загруженной оргструктуры (снимок не передан)',
        );
    }
    const hasTagDimension = spec.groupBy.includes('tag');
    const callLevel = spec.measures.some((m) => CALL_LEVEL_MEASURES.includes(m));
    if (!hasTagDimension && callLevel && spec.measures.some(isTagMeasure)) {
        throw new ArgumentInvalidError(
            'Неподходящий показатель: tag_share без groupBy tag нельзя сочетать с показателями звонка (балл, длительность, доля проблемных)',
        );
    }

    if (
        spec.metricIds.length > 1 &&
        !spec.groupBy.includes('metric') &&
        callLevel &&
        spec.measures.some(isMetricMeasure)
    ) {
        throw new ArgumentInvalidError(
            'Неподходящий набор: при нескольких метриках в metricIds показатели звонка (балл, длительность, доля проблемных) вместе с показателями метрики считаются по размноженным строкам; запросите их отдельно или добавьте groupBy metric',
        );
    }

    const ctx: CatalogContext = {
        periodBasis: filter.period.by,
        tagId: spec.tagId === undefined ? undefined : Number(spec.tagId),
        org:
            org === null
                ? undefined
                : {
                      emails: [...org.departmentByEmail.keys()],
                      departmentIds: [...org.departmentByEmail.values()],
                  },
    };
    const where = CallFilterSqlBuilder.build(filter).conditions;

    const dims = spec.groupBy.map((name) => ({ name, def: DIMENSIONS[name](ctx) }));
    const otherDims = dims.filter((d) => d.name !== 'tag');
    const gcSource = hasTagDimension ? sql.fragment`gc.n` : undefined;
    const measures = spec.measures.map((name) => ({
        name,
        def: MEASURES[name]({ groupCalls: gcSource ?? CALLS_COUNT }),
    }));

    const plan = buildPlan(spec, ctx, dims, measures, where);
    const gcJoin = hasTagDimension
        ? groupCallsJoin(spec, ctx, otherDims, where)
        : { join: undefined, group: [] as FragmentSqlToken[] };

    const keys = dims.map(
        (d, i) => sql.fragment`${d.def.key}::text AS ${sql.identifier([col('k', i)])}`,
    );
    const labels = dims.map(
        (d, i) => sql.fragment`min(${d.def.label})::text AS ${sql.identifier([col('l', i)])}`,
    );
    const values = measures.map(
        (m, i) => sql.fragment`(${m.def.expr})::float8 AS ${sql.identifier([col('m', i)])}`,
    );
    const having: FragmentSqlToken[] = [];
    if (spec.minCalls > 0) having.push(sql.fragment`${CALLS_COUNT} >= ${spec.minCalls}`);
    for (const h of spec.having) {
        const expr = measures.find((m) => m.name === h.measure)?.def.expr;
        if (expr === undefined) continue;
        if (h.min !== undefined) having.push(sql.fragment`(${expr}) >= ${h.min}`);
        if (h.max !== undefined) having.push(sql.fragment`(${expr}) <= ${h.max}`);
    }
    const sortIndex = measures.findIndex((m) => m.name === spec.sort.by);
    const direction = spec.sort.dir === 'asc' ? sql.fragment`ASC` : sql.fragment`DESC`;
    const orderBy = [
        sql.fragment`${sql.identifier([col('m', sortIndex)])} ${direction} NULLS LAST`,
        ...dims.map((_, i) => sql.fragment`${sql.identifier([col('k', i)])} NULLS LAST`),
    ];
    const groupBy = [...plan.groupBy, ...gcJoin.group];
    const selectParts = [
        ...keys,
        ...labels,
        sql.fragment`${CALLS_COUNT} AS calls`,
        ...values,
        sql.fragment`count(*) OVER () AS total_rows`,
    ];

    const raw = await connection.any(sql.type(rawRow)`
        SELECT ${joinList(selectParts, ', ')}
        FROM ${plan.from}
        ${gcJoin.join ?? sql.fragment``}
        ${whereClause(plan.conditions)}
        ${groupBy.length > 0 ? sql.fragment`GROUP BY ${joinList(groupBy, ', ')}` : sql.fragment``}
        ${having.length > 0 ? sql.fragment`HAVING ${joinList(having, ' AND ')}` : sql.fragment``}
        ORDER BY ${joinList(orderBy, ', ')}
        LIMIT ${spec.limit}
    `);

    const rows = raw.map((r) => toRow(r, spec, dims, measures, org));
    const totalRows = raw.length > 0 ? Number(raw[0].total_rows) : 0;
    const totals = await loadTotals(connection, spec, ctx, where);
    return { rows, totals, totalRows };
}

function whereClause(conditions: readonly FragmentSqlToken[]): FragmentSqlToken {
    return conditions.length === 0
        ? sql.fragment``
        : sql.fragment`WHERE ${joinList(conditions, ' AND ')}`;
}

/** FROM с JOIN-ами измерений/показателей и условия (фильтр + метрика из спеки). */
function buildPlan(
    spec: AggregationSpec,
    ctx: CatalogContext,
    dims: Plan['dims'],
    measures: Plan['measures'],
    where: readonly FragmentSqlToken[],
    grouped = true,
): Pick<Plan, 'from' | 'conditions' | 'groupBy'> {
    const ids: JoinId[] = [
        ...dims.flatMap((d) => d.def.joins),
        ...measures.flatMap((m) => m.def.joins),
    ];
    const conditions = [...where];
    const msJoined = ids.includes('metricScores') || ids.includes('metricGroup');
    // Группы метрик без метрики: JOIN-ы оценок размножают звонки внутри группы, поэтому
    // звонок попадает в группу один раз (DISTINCT call_id, group_id под алиасом `m`).
    const dedupeGroups =
        grouped &&
        spec.groupBy.includes('metric_group') &&
        !spec.groupBy.includes('metric') &&
        spec.metricIds.length === 0;
    let joins: FragmentSqlToken[];
    if (dedupeGroups) {
        const rest = ids.filter((id) => id !== 'metricScores' && id !== 'metricGroup');
        joins = [
            ...joinsFor(rest, ctx),
            sql.fragment`JOIN (
    SELECT DISTINCT ms.call_id, m.group_id
    FROM vocal_ai_call_metric_scores ms
    JOIN vocal_ai_metrics m ON m.metric_id = ms.metric_id
) m ON m.call_id = c.call_id
LEFT JOIN vocal_ai_metric_groups mg ON mg.group_id = m.group_id`,
        ];
    } else {
        joins = joinsFor(ids, ctx);
        if (msJoined) conditions.push(...metricCondition(spec));
    }
    return {
        from: sql.fragment`vocal_ai_calls c ${joinList(joins, ' ')}`,
        conditions,
        groupBy: dims.map((d) => d.def.key),
    };
}

/**
 * Звонки группы без тега (знаменатель `tag_share`): по остальным измерениям; без них - все
 * звонки набора. Колонка `gc.n` входит в GROUP BY внешнего запроса.
 */
function groupCallsJoin(
    spec: AggregationSpec,
    ctx: CatalogContext,
    otherDims: Plan['dims'],
    where: readonly FragmentSqlToken[],
): { join: FragmentSqlToken; group: FragmentSqlToken[] } {
    const ids = otherDims.flatMap((d) => d.def.joins);
    const conditions = [...where];
    if (ids.includes('metricScores') || ids.includes('metricGroup')) {
        conditions.push(...metricCondition(spec));
    }
    const joins = joinsFor(ids, ctx);
    const other: Plan['dims'][number] | undefined = otherDims.at(0);
    const keySelect = other ? sql.fragment`${other.def.key}::text AS k,` : sql.fragment``;
    const keyGroup = other ? sql.fragment`GROUP BY ${other.def.key}` : sql.fragment``;
    const on = other
        ? sql.fragment`gc.k IS NOT DISTINCT FROM (${other.def.key})::text`
        : sql.fragment`TRUE`;
    return {
        join: sql.fragment`LEFT JOIN (
    SELECT ${keySelect} ${CALLS_COUNT} AS n
    FROM vocal_ai_calls c ${joinList(joins, ' ')}
    ${whereClause(conditions)}
    ${keyGroup}
) gc ON ${on}`,
        group: [sql.fragment`gc.n`],
    };
}

function toRow(
    raw: Record<string, unknown>,
    spec: AggregationSpec,
    dims: Plan['dims'],
    measures: Plan['measures'],
    org: OrgSnapshot | null,
): AggregateRow {
    const dimensions: AggregateRow['dimensions'] = {};
    const labels: AggregateRow['labels'] = {};
    dims.forEach((d, i) => {
        const key = toText(raw[col('k', i)]);
        let label = toText(raw[col('l', i)]);
        if (d.name === 'department') {
            label =
                key === null
                    ? NO_DEPARTMENT_LABEL
                    : (org?.departments.find((dep) => dep.id === key)?.name ?? key);
        }
        dimensions[d.name] = TIME_DIMENSIONS.includes(d.name) ? label : key;
        labels[d.name] = label;
    });
    const values: AggregateRow['measures'] = {};
    measures.forEach((m, i) => {
        values[m.name] = toNumber(raw[col('m', i)]);
    });
    const calls = Number(raw.calls);
    const row: AggregateRow = { dimensions, labels, calls, measures: values };
    if (spec.groupBy.includes('department') && dimensions.department === null) {
        row.unmatchedCalls = calls;
    }
    return row;
}

/**
 * Итог по всему набору звонков (без группировок, `having`, `minCalls` и `limit`). Показатели,
 * чьи JOIN-ы размножают звонки (метрики без метрики в спеке, теги), при наличии показателей
 * звонка не считаются (null), чтобы не искажать средние.
 */
async function loadTotals(
    connection: CommonQueryMethods,
    spec: AggregationSpec,
    ctx: CatalogContext,
    where: readonly FragmentSqlToken[],
): Promise<AggregateRow> {
    const callLevel = spec.measures.some((m) => CALL_LEVEL_MEASURES.includes(m));
    const multiplying = (m: Measure): boolean =>
        isTagMeasure(m) || (isMetricMeasure(m) && spec.metricIds.length !== 1);
    const skipped = new Set(callLevel ? spec.measures.filter(multiplying) : []);
    const active = spec.measures
        .filter((m) => m !== 'calls' && !skipped.has(m))
        .map((name) => ({ name, def: MEASURES[name]({ groupCalls: CALLS_COUNT }) }));
    const plan = buildPlan(spec, ctx, [], active, where, false);
    const values = active.map(
        (m, i) => sql.fragment`(${m.def.expr})::float8 AS ${sql.identifier([col('m', i)])}`,
    );
    const select = [sql.fragment`${CALLS_COUNT} AS calls`, ...values];
    const [metricsRow] = await connection.any(sql.type(rawRow)`
        SELECT ${joinList(select, ', ')}
        FROM ${plan.from}
        ${whereClause(plan.conditions)}
    `);
    const [callsRow] = await connection.any(sql.type(rawRow)`
        SELECT ${CALLS_COUNT} AS calls
        FROM vocal_ai_calls c
        ${whereClause(where)}
    `);
    const calls = Number(callsRow.calls);
    const measures: AggregateRow['measures'] = {};
    for (const name of spec.measures) {
        if (name === 'calls') {
            measures.calls = calls;
            continue;
        }
        const index = active.findIndex((m) => m.name === name);
        measures[name] = index < 0 ? null : toNumber(metricsRow[col('m', index)]);
    }
    return { dimensions: {}, labels: {}, calls, measures };
}
