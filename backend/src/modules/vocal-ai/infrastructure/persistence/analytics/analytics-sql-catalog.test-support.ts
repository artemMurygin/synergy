import { z } from 'zod';
import { sql, type DatabasePool, type FragmentSqlToken } from 'slonik';
import { type Dimension, type Measure } from '../../../domain/analytics/dimensions';
import {
    DIMENSIONS,
    joinsFor,
    MEASURES,
    type CatalogContext,
    type JoinId,
    type MeasureContext,
} from './analytics-sql-catalog';

export type CatalogRow = Record<Measure, number | null> & {
    key: string | null;
    label: string | null;
};

const rawRow = z.record(z.string(), z.unknown());

function toNumber(value: unknown): number | null {
    if (value === null || value === undefined) {
        return null;
    }
    return Number(value);
}

function toCatalogRow(raw: Record<string, unknown>): CatalogRow {
    const key = raw.key;
    const label = raw.label;
    return {
        key: typeof key === 'string' ? key : null,
        label: typeof label === 'string' ? label : null,
        calls: toNumber(raw.calls),
        avg_score_pct: toNumber(raw.avg_score_pct),
        min_score_pct: toNumber(raw.min_score_pct),
        max_score_pct: toNumber(raw.max_score_pct),
        problem_share: toNumber(raw.problem_share),
        avg_duration: toNumber(raw.avg_duration),
        sum_duration: toNumber(raw.sum_duration),
        metric_avg_score: toNumber(raw.metric_avg_score),
        metric_avg_pct: toNumber(raw.metric_avg_pct),
        metric_fail_share: toNumber(raw.metric_fail_share),
        exceptions: toNumber(raw.exceptions),
        exceptions_share: toNumber(raw.exceptions_share),
        tag_share: toNumber(raw.tag_share),
    };
}

export async function runCatalogRow(
    pool: DatabasePool,
    options: Parameters<typeof runCatalogQuery>[1],
): Promise<CatalogRow> {
    const rows = await runCatalogQuery(pool, options);
    if (rows.length === 0) {
        throw new Error('Catalog query returned no rows');
    }
    return rows[0];
}

/**
 * Собирает запрос «группировка по одному измерению + показатели» только из каталога
 * (для DB-тестов каталога; боевой запрос строит analytics-aggregate.query).
 */
export async function runCatalogQuery(
    pool: DatabasePool,
    options: {
        dimension?: Dimension;
        measures: Measure[];
        ctx?: CatalogContext;
        measureCtx?: MeasureContext;
        where?: FragmentSqlToken;
    },
): Promise<CatalogRow[]> {
    const ctx = options.ctx ?? {};
    const dimension =
        options.dimension === undefined ? undefined : DIMENSIONS[options.dimension](ctx);
    const defs = options.measures.map((m) => ({
        name: m,
        def: MEASURES[m](options.measureCtx ?? {}),
    }));
    const joinIds: JoinId[] = [
        'project',
        ...(dimension?.joins ?? []),
        ...defs.flatMap((d) => d.def.joins),
    ];
    const joins = joinsFor(joinIds, ctx);
    const columns = defs.map((d) => sql.fragment`${d.def.expr} AS ${sql.identifier([d.name])}`);
    const select = dimension
        ? sql.fragment`${dimension.key}::text AS key, min(${dimension.label}) AS label, ${sql.join(columns, sql.fragment`, `)}`
        : sql.fragment`NULL::text AS key, NULL::text AS label, ${sql.join(columns, sql.fragment`, `)}`;
    const groupBy = dimension ? sql.fragment`GROUP BY ${dimension.key}` : sql.fragment``;
    const where = options.where ?? sql.fragment`TRUE`;
    const rows = await pool.any(sql.type(rawRow)`
        SELECT ${select}
        FROM vocal_ai_calls c
        ${sql.join(joins, sql.fragment`\n`)}
        WHERE ${where}
        ${groupBy}
        ORDER BY 1 NULLS LAST
    `);
    return rows.map(toCatalogRow);
}
