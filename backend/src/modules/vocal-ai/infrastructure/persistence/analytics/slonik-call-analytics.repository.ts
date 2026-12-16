import { Inject, Injectable } from '@nestjs/common';
import { sql, type CommonQueryMethods, type DatabasePool } from 'slonik';
import { PG_POOL } from '../../../../../database/postgres/database.constants';
import type {
    AggregateRow,
    CallSearchItem,
    CallSections,
    EmployeeCandidate,
    LookupItem,
    LookupKind,
    MetricCandidate,
} from '../../../domain/analytics/analytics-results';
import type { AggregationSpec } from '../../../domain/analytics/aggregation-spec.value-object';
import type { CallFilter } from '../../../domain/analytics/call-filter.value-object';
import type { CallSectionsSpec } from '../../../domain/analytics/call-sections-spec.value-object';
import type { OrgSnapshot } from '../../../domain/analytics/org-snapshot';
import type { SearchSpec } from '../../../domain/analytics/search-spec.value-object';
import { AnalyticsQueryTimeoutError } from '../../../domain/errors';
import type { CallAnalyticsQueryPort } from '../../../domain/ports/call-analytics-query.port';
import type { CallId } from '../../../domain/value-objects/call-id.value-object';
import { VocalAiSettings } from '../../config/vocal-ai-settings';
import { aggregateCalls } from './analytics-aggregate.query';
import {
    findEmployees,
    findMetricCandidates,
    knownEmployeeKeys,
    lookupReference,
} from './analytics-lookup.query';
import { unsupportedProblemRuleProjects } from './analytics-problem-rule.query';
import { getSections } from './analytics-sections.query';
import { searchCalls } from './analytics-search.query';

export const ANALYTICS_TIMEOUT_HINT = 'запрос слишком тяжёлый, сузьте период или фильтр';

const QUERY_CANCELED_SQLSTATE = '57014';

const isStatementTimeout = (error: unknown): boolean => {
    const seen = new Set<unknown>();
    let current: unknown = error;
    while (typeof current === 'object' && current !== null && !seen.has(current)) {
        seen.add(current);
        const e = current as { code?: unknown; message?: unknown; cause?: unknown };
        if (e.code === QUERY_CANCELED_SQLSTATE) return true;
        if (typeof e.message === 'string' && /statement timeout/i.test(e.message)) return true;
        current = e.cause;
    }
    return false;
};

/**
 * Аналитические запросы: каждый вызов в транзакции `READ ONLY` с `SET LOCAL statement_timeout`.
 * Логика запросов - в модулях `analytics-*.query.ts`.
 */
@Injectable()
export class SlonikCallAnalyticsRepository implements CallAnalyticsQueryPort {
    constructor(
        @Inject(PG_POOL) private readonly pool: DatabasePool,
        private readonly settings: VocalAiSettings,
    ) {}

    async runReadOnly<T>(work: (connection: CommonQueryMethods) => Promise<T>): Promise<T> {
        try {
            return await this.pool.transaction(async (connection) => {
                await connection.query(sql.unsafe`SET TRANSACTION READ ONLY`);
                await connection.query(
                    sql.unsafe`SELECT set_config('statement_timeout', ${String(this.settings.analyticsStatementTimeoutMs)}, true)`,
                );
                return work(connection);
            });
        } catch (error) {
            if (isStatementTimeout(error)) {
                throw new AnalyticsQueryTimeoutError(ANALYTICS_TIMEOUT_HINT);
            }
            throw error;
        }
    }

    aggregate(
        filter: CallFilter,
        spec: AggregationSpec,
        org: OrgSnapshot | null,
    ): Promise<{ rows: AggregateRow[]; totals: AggregateRow; totalRows: number }> {
        return this.runReadOnly((c) => aggregateCalls(c, filter, spec, org));
    }

    search(
        filter: CallFilter,
        spec: SearchSpec,
    ): Promise<{ calls: CallSearchItem[]; total: number }> {
        return this.runReadOnly((c) => searchCalls(c, filter, spec));
    }

    getSections(callId: CallId, spec: CallSectionsSpec): Promise<CallSections | null> {
        return this.runReadOnly((c) => getSections(c, callId.value, spec));
    }

    findEmployees(query: string, limit: number): Promise<EmployeeCandidate[]> {
        return this.runReadOnly((c) => findEmployees(c, query, limit));
    }

    knownEmployeeKeys(keys: readonly string[], projectId?: string): Promise<string[]> {
        return this.runReadOnly((c) => knownEmployeeKeys(c, keys, projectId));
    }

    lookupReference(
        kind: Exclude<LookupKind, 'employee' | 'department' | 'metric'>,
        query: string,
        projectId: string | undefined,
        limit: number,
    ): Promise<LookupItem[]> {
        return this.runReadOnly((c) => lookupReference(c, kind, query, projectId, limit));
    }

    findMetricCandidates(
        query: string,
        projectId: string | undefined,
        match: 'all' | 'any',
        limit: number,
    ): Promise<MetricCandidate[]> {
        return this.runReadOnly((c) => findMetricCandidates(c, query, projectId, match, limit));
    }

    unsupportedProblemRuleProjects(
        filter: CallFilter,
    ): Promise<{ projectId: string; title: string }[]> {
        return this.runReadOnly((c) => unsupportedProblemRuleProjects(c, filter));
    }
}
