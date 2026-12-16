import type { AnalyticsQueryLimits } from '../analytics/analytics-query-limits';
import type { AnalyticsQueryResult } from '../analytics/analytics-query-result';
import type { AnalyticsSql } from '../analytics/analytics-sql';

export abstract class SiteMonitorAnalyticsQueryPort {
    /** Выполняет проверенный запрос; бросает AnalyticsQueryError('timeout' | 'invalid'). */
    abstract run(sql: AnalyticsSql, limits: AnalyticsQueryLimits): Promise<AnalyticsQueryResult>;
}
