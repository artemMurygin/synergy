import {
    sql,
    type DatabasePool,
    type DatabasePoolConnection,
    type QuerySqlToken,
    type QueryResult,
} from 'slonik';
import type { AnalyticsQueryLimits } from '../../application/analytics/analytics-query-limits';
import type {
    AnalyticsCell,
    AnalyticsQueryResult,
} from '../../application/analytics/analytics-query-result';
import type { AnalyticsSql } from '../../application/analytics/analytics-sql';
import { SiteMonitorAnalyticsQueryPort } from '../../application/ports/site-monitor-analytics-query.port';
import { AnalyticsQueryError } from '../../domain/errors';
import { toAnalyticsCell, toAnalyticsQueryError } from './analytics-cell';

const LOCK_TIMEOUT = '1s';
const IDLE_TRANSACTION_FACTOR = 2;
const CURSOR = 'sm_query';

/** Текст запроса как есть (проверен guard'ом): шаблонный тег Slonik без подстановок. */
function rawQuery(text: string): QuerySqlToken {
    return sql.unsafe(Object.assign([text], { raw: Object.freeze([text]) }));
}

/**
 * Выполняет проверенный аналитический запрос на собственном пуле (не общий PG_POOL):
 * транзакция READ ONLY, локальные таймауты и work_mem, курсор с `FETCH maxRows + 1`, откат.
 * SET LOCAL выполняется через set_config(..., true) - то же самое, но со значениями-параметрами.
 */
export class SiteMonitorAnalyticsQuery extends SiteMonitorAnalyticsQueryPort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    async run(query: AnalyticsSql, limits: AnalyticsQueryLimits): Promise<AnalyticsQueryResult> {
        try {
            return await this.pool.connect(async (connection) => {
                await connection.query(sql.unsafe`START TRANSACTION READ ONLY`);
                try {
                    return await this.execute(connection, query.text, limits);
                } finally {
                    await connection.query(sql.unsafe`ROLLBACK`);
                }
            });
        } catch (error) {
            throw toAnalyticsQueryError(error);
        }
    }

    private async execute(
        connection: DatabasePoolConnection,
        text: string,
        limits: AnalyticsQueryLimits,
    ): Promise<AnalyticsQueryResult> {
        const settings: [string, string][] = [
            ['statement_timeout', String(limits.timeoutMs)],
            ['lock_timeout', LOCK_TIMEOUT],
            [
                'idle_in_transaction_session_timeout',
                String(limits.timeoutMs * IDLE_TRANSACTION_FACTOR),
            ],
            ['work_mem', `${String(limits.workMemMb)}MB`],
        ];
        for (const [name, value] of settings) {
            await connection.query(sql.unsafe`SELECT set_config(${name}, ${value}, true)`);
        }
        await connection.query(rawQuery(`DECLARE ${CURSOR} NO SCROLL CURSOR FOR ${text}`));
        const fetched = await connection.query(
            rawQuery(`FETCH ${String(limits.maxRows + 1)} FROM ${CURSOR}`),
        );
        return toResult(fetched, limits);
    }
}

function toResult(
    fetched: QueryResult<unknown>,
    limits: AnalyticsQueryLimits,
): AnalyticsQueryResult {
    const fields = fetched.fields;
    const names = fields.map((field) => field.name);
    const duplicates = [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
    if (duplicates.length > 0) {
        throw new AnalyticsQueryError(
            'invalid',
            `повторяются имена столбцов результата: ${duplicates.join(', ')}; задайте разные алиасы через AS`,
        );
    }
    const truncated = fetched.rows.length > limits.maxRows;
    const rows: AnalyticsCell[][] = fetched.rows
        .slice(0, limits.maxRows)
        .map((row) =>
            fields.map((field) =>
                toAnalyticsCell(
                    (row as Record<string, unknown>)[field.name],
                    limits.cellMaxChars,
                    field.dataTypeId,
                ),
            ),
        );
    return {
        columns: fields.map((field) => field.name),
        rows,
        rowCount: rows.length,
        truncated,
    };
}
