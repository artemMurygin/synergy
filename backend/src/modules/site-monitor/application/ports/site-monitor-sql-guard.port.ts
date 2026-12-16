import type { AnalyticsSql } from '../analytics/analytics-sql';

export abstract class SiteMonitorSqlGuardPort {
    /** Бросает AnalyticsQueryError('rejected'), если запрос не разрешён. */
    abstract check(sql: AnalyticsSql): Promise<void>;
}
