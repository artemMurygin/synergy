import { vi } from 'vitest';
import type {
    EmployeeCandidate,
    LookupItem,
    LookupKind,
    MetricCandidate,
} from '../../domain/analytics/analytics-results';
import type { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';

type ReferenceKind = Exclude<LookupKind, 'employee' | 'department' | 'metric'>;

export interface FakeCallAnalyticsQueryOptions {
    employees?: EmployeeCandidate[];
    metrics?: MetricCandidate[];
    reference?: Partial<Record<ReferenceKind, LookupItem[]>>;
}

/** Test double: ищет сотрудников по подстроке ФИО/managerId, справочники отдаёт как есть. */
export class FakeCallAnalyticsQuery implements CallAnalyticsQueryPort {
    readonly findEmployeesCalls: string[] = [];
    readonly aggregate = vi.fn();
    readonly search = vi.fn();
    readonly getSections = vi.fn();
    readonly unsupportedProblemRuleProjects = vi.fn().mockResolvedValue([]);

    constructor(private readonly options: FakeCallAnalyticsQueryOptions = {}) {}

    findEmployees(query: string, limit: number): Promise<EmployeeCandidate[]> {
        this.findEmployeesCalls.push(query);
        const norm = (s: string): string => s.toLowerCase().replaceAll('ё', 'е');
        const tokens = norm(query).split(/\s+/).filter(Boolean);
        const all = this.options.employees ?? [];
        const exact = all.filter(
            (e) => norm(e.fullName) === norm(query) || norm(e.managerId ?? '') === norm(query),
        );
        if (exact.length > 0) return Promise.resolve(exact.slice(0, limit));
        const found = all.filter((e) => {
            const hay = norm(`${e.fullName} ${e.managerId ?? ''}`);
            return tokens.every((t) => hay.includes(t));
        });
        return Promise.resolve(found.slice(0, limit));
    }

    knownEmployeeKeys(keys: readonly string[]): Promise<string[]> {
        const present = new Set(
            (this.options.employees ?? []).map((e) => (e.managerId ?? e.key).toLowerCase()),
        );
        return Promise.resolve(keys.filter((k) => present.has(k.toLowerCase())));
    }

    /** Как SQL: all - все токены подстрокой (или совпал id), any - любой токен. */
    findMetricCandidates(
        query: string,
        projectId: string | undefined,
        match: 'all' | 'any',
        limit: number,
    ): Promise<MetricCandidate[]> {
        const norm = (s: string): string => s.toLowerCase().replaceAll('ё', 'е');
        const tokens = norm(query).split(/\s+/).filter(Boolean);
        const found = (this.options.metrics ?? []).filter((m) => {
            if (projectId !== undefined && m.projectId !== projectId) return false;
            const title = norm(m.title);
            const test = (t: string): boolean => title.includes(t);
            return (
                m.metricId === query.trim() ||
                (match === 'all' ? tokens.every(test) : tokens.some(test))
            );
        });
        return Promise.resolve(found.slice(0, limit));
    }

    lookupReference(
        kind: ReferenceKind,
        query: string,
        _projectId: string | undefined,
        limit: number,
    ): Promise<LookupItem[]> {
        const q = query.toLowerCase();
        const items = (this.options.reference?.[kind] ?? []).filter(
            (i) => i.id.toLowerCase() === q || i.name.toLowerCase().includes(q),
        );
        return Promise.resolve(items.slice(0, limit));
    }
}

export class FakeOrgStructure implements OrgStructurePort {
    constructor(private readonly org: OrgSnapshot) {}

    snapshot(): Promise<OrgSnapshot> {
        return Promise.resolve(this.org);
    }
}
