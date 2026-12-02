import type { LookupItem, LookupKind } from '../../domain/analytics/analytics-results';
import { rankMetricCandidates } from '../../domain/analytics/metric-lookup-ranking';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';

export const LOOKUP_LIMIT = 20;

/** Окно кандидатов-метрик для ранжирования в домене. */
const METRIC_CANDIDATES_WINDOW = 200;

const norm = (s: string): string => s.trim().toLowerCase().replaceAll('ё', 'е');

export class LookupReferenceUseCase {
    constructor(
        private readonly query: CallAnalyticsQueryPort,
        private readonly org: OrgStructurePort,
    ) {}

    async execute(kind: LookupKind, query: string, projectId?: string): Promise<LookupItem[]> {
        if (kind === 'employee') return this.employees(query);
        if (kind === 'department') return this.departments(query);
        if (kind === 'metric') return this.metrics(query, projectId);
        return this.query.lookupReference(kind, query, projectId, LOOKUP_LIMIT);
    }

    private async metrics(query: string, projectId?: string): Promise<LookupItem[]> {
        let candidates = await this.query.findMetricCandidates(
            query,
            projectId,
            'all',
            METRIC_CANDIDATES_WINDOW,
        );
        if (candidates.length === 0 && query.trim().split(/\s+/).length > 1) {
            candidates = await this.query.findMetricCandidates(
                query,
                projectId,
                'any',
                METRIC_CANDIDATES_WINDOW,
            );
        }
        return rankMetricCandidates(query, candidates, LOOKUP_LIMIT);
    }

    private async employees(query: string): Promise<LookupItem[]> {
        const found = await this.query.findEmployees(query, LOOKUP_LIMIT);
        return found.slice(0, LOOKUP_LIMIT).map((e) => ({
            id: e.managerId ?? e.key,
            name: e.fullName,
            kind: 'employee' as const,
            extra: { managerId: e.managerId, projects: e.projects.join(', '), calls: e.calls },
        }));
    }

    private async departments(query: string): Promise<LookupItem[]> {
        const snapshot = await this.org.snapshot();
        const wanted = norm(query);
        return snapshot.departments
            .filter((d) => d.id === query || norm(d.name).includes(wanted))
            .slice(0, LOOKUP_LIMIT)
            .map((d) => ({
                id: d.id,
                name: d.name,
                kind: 'department' as const,
                extra: { employees: snapshot.employeeEmailsOf([d.id]).length },
            }));
    }
}
