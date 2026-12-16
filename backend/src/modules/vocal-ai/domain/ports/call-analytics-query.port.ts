import type { CallId } from '../value-objects/call-id.value-object';
import type {
    AggregateRow,
    CallSearchItem,
    CallSections,
    EmployeeCandidate,
    LookupItem,
    LookupKind,
    MetricCandidate,
} from '../analytics/analytics-results';
import type { AggregationSpec } from '../analytics/aggregation-spec.value-object';
import type { CallFilter } from '../analytics/call-filter.value-object';
import type { CallSectionsSpec } from '../analytics/call-sections-spec.value-object';
import type { OrgSnapshot } from '../analytics/org-snapshot';
import type { SearchSpec } from '../analytics/search-spec.value-object';

/** Только чтение локального хранилища; HTTP к VocalAI и запись не используются. */
export interface CallAnalyticsQueryPort {
    aggregate(
        filter: CallFilter,
        spec: AggregationSpec,
        org: OrgSnapshot | null,
    ): Promise<{ rows: AggregateRow[]; totals: AggregateRow; totalRows: number }>;
    search(
        filter: CallFilter,
        spec: SearchSpec,
    ): Promise<{ calls: CallSearchItem[]; total: number }>;
    getSections(callId: CallId, spec: CallSectionsSpec): Promise<CallSections | null>;
    findEmployees(query: string, limit: number): Promise<EmployeeCandidate[]>;
    /** Какие из ключей (email lower-case) встречаются в звонках (только проекта projectId, если задан). */
    knownEmployeeKeys(keys: readonly string[], projectId?: string): Promise<string[]>;
    lookupReference(
        kind: Exclude<LookupKind, 'employee' | 'department' | 'metric'>,
        query: string,
        projectId: string | undefined,
        limit: number,
    ): Promise<LookupItem[]>;
    /** Кандидаты-метрики (до `limit`, окно по числу оценок) для `rankMetricCandidates`. */
    findMetricCandidates(
        query: string,
        projectId: string | undefined,
        match: 'all' | 'any',
        limit: number,
    ): Promise<MetricCandidate[]>;
    unsupportedProblemRuleProjects(
        filter: CallFilter,
    ): Promise<{ projectId: string; title: string }[]>;
}

export const CALL_ANALYTICS_QUERY_PORT = Symbol('CallAnalyticsQueryPort');
