import { CallFilter } from '../../domain/analytics/call-filter.value-object';
import type { CallFilterProps } from '../../domain/analytics/call-filter.value-object';
import type { EmployeeCandidate, LookupItem } from '../../domain/analytics/analytics-results';
import { EmployeeKey } from '../../domain/analytics/employee-key.value-object';
import { FilterEcho } from '../../domain/analytics/filter-echo';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';

/** Фильтр от агента: сотрудники и отделы ещё в виде ФИО/managerId и id/названий. */
export type ResolveCallFilterInput = Omit<CallFilterProps, 'employeeKeys'> & {
    employees?: string[];
    departments?: string[];
};

export type ResolveCallFilterResult =
    | { kind: 'ok'; filter: CallFilter; echo: FilterEcho }
    | { kind: 'ambiguous'; name: string; candidates: EmployeeCandidate[] }
    | { kind: 'not_found'; what: string; values: string[] }
    | { kind: 'org_structure_missing' };

const CANDIDATES_LIMIT = 10;
const LOOKUP_LIMIT = 20;
/** Ключ, который не совпадает ни с одним сотрудником: пустое пересечение условий. */
const NO_MATCH_KEY = 'name:\u0000no-match';

type ReferenceKind = 'metric' | 'tag' | 'summary_type';
type Failure = Exclude<ResolveCallFilterResult, { kind: 'ok' }>;

const norm = (s: string): string => s.trim().toLowerCase().replaceAll('ё', 'е');

export class ResolveCallFilterUseCase {
    constructor(
        private readonly query: CallAnalyticsQueryPort,
        private readonly org: OrgStructurePort,
    ) {}

    async execute(input: ResolveCallFilterInput): Promise<ResolveCallFilterResult> {
        const { employees, departments, ...rest } = input;

        const employeeStep = await this.resolveEmployees(employees ?? []);
        if ('kind' in employeeStep) return employeeStep;

        const departmentStep = await this.resolveDepartments(departments ?? []);
        if ('kind' in departmentStep) return departmentStep;

        const metricNames = await this.resolveReference(
            'metric',
            (input.metrics ?? []).map((m) => m.metricId),
        );
        if ('kind' in metricNames) return metricNames;

        const anyOf = await this.resolveReference('tag', input.tags?.anyOf ?? []);
        if ('kind' in anyOf) return anyOf;
        const allOf = await this.resolveReference('tag', input.tags?.allOf ?? []);
        if ('kind' in allOf) return allOf;
        const noneOf = await this.resolveReference('tag', input.tags?.noneOf ?? []);
        if ('kind' in noneOf) return noneOf;

        const summaries = await this.resolveReference(
            'summary_type',
            input.text?.summaryTypeIds ?? [],
        );
        if ('kind' in summaries) return summaries;

        const keys = combineKeys(employeeStep.keys, departmentStep.keys);
        const filter = CallFilter.create({
            ...rest,
            employeeKeys: keys.map((k) => new EmployeeKey(k)),
        });
        const echo = FilterEcho.create({
            employees: employeeStep.names,
            departments: departmentStep.names,
            metrics: metricNames.names,
            tags: { anyOf: anyOf.names, allOf: allOf.names, noneOf: noneOf.names },
            values: summaries.names.map((n) => `саммари: ${n}`),
            period: {
                from: input.period?.from?.toISOString(),
                to: input.period?.to?.toISOString(),
                by: filter.period.by,
            },
        });
        return { kind: 'ok', filter, echo };
    }

    private async resolveEmployees(
        values: readonly string[],
    ): Promise<{ keys: string[] | null; names: string[] } | Failure> {
        if (values.length === 0) return { keys: null, names: [] };
        const keys: string[] = [];
        const names: string[] = [];
        const missing: string[] = [];
        for (const value of values) {
            const candidates = await this.query.findEmployees(value, CANDIDATES_LIMIT);
            const picked = pickEmployee(value, candidates);
            if (picked === 'none') {
                missing.push(value);
            } else if (picked === 'many') {
                return { kind: 'ambiguous', name: value, candidates };
            } else {
                keys.push(picked.key);
                names.push(picked.fullName);
            }
        }
        if (missing.length > 0) return { kind: 'not_found', what: 'employee', values: missing };
        return { keys, names };
    }

    private async resolveDepartments(
        values: readonly string[],
    ): Promise<{ keys: string[] | null; names: string[] } | Failure> {
        if (values.length === 0) return { keys: null, names: [] };
        const snapshot = await this.org.snapshot();
        const known = await this.query.anyEmployeeKnown([...snapshot.departmentByEmail.keys()]);
        if (!known) return { kind: 'org_structure_missing' };

        const ids: string[] = [];
        const names: string[] = [];
        const missing: string[] = [];
        for (const value of values) {
            const wanted = norm(value);
            const dep = snapshot.departments.find(
                (d) => d.id === value || norm(d.id) === wanted || norm(d.name) === wanted,
            );
            if (dep === undefined) {
                missing.push(value);
            } else {
                ids.push(dep.id);
                names.push(dep.name);
            }
        }
        if (missing.length > 0) return { kind: 'not_found', what: 'department', values: missing };
        return { keys: snapshot.employeeEmailsOf(ids), names };
    }

    private async resolveReference(
        kind: ReferenceKind,
        ids: readonly string[],
    ): Promise<{ names: string[] } | Failure> {
        const names: string[] = [];
        const missing: string[] = [];
        for (const id of ids) {
            const items = await this.query.lookupReference(kind, id, undefined, LOOKUP_LIMIT);
            const item = items.find((i: LookupItem) => i.id === id);
            if (item === undefined) missing.push(id);
            else names.push(displayName(kind, item));
        }
        if (missing.length > 0) return { kind: 'not_found', what: kind, values: missing };
        return { names };
    }
}

/** Для значения тега в описании фильтра - «Тег: значение»; название тега лежит в extra.tag. */
function displayName(kind: ReferenceKind, item: LookupItem): string {
    if (kind !== 'tag') return item.name;
    const tag = item.extra?.tag;
    return typeof tag === 'string' && tag !== '' ? `${tag}: ${item.name}` : item.name;
}

function pickEmployee(
    value: string,
    candidates: readonly EmployeeCandidate[],
): EmployeeCandidate | 'none' | 'many' {
    if (candidates.length === 0) return 'none';
    const wanted = norm(value);
    const exact = candidates.filter(
        (c) => norm(c.managerId ?? '') === wanted || norm(c.fullName) === wanted,
    );
    if (exact.length === 1) return exact[0];
    if (candidates.length === 1) return candidates[0];
    return 'many';
}

/** Условия по сотрудникам и отделам объединяются по И: пересечение ключей. */
function combineKeys(byEmployee: string[] | null, byDepartment: string[] | null): string[] {
    if (byEmployee === null && byDepartment === null) return [];
    let keys: string[];
    if (byEmployee === null) keys = byDepartment ?? [];
    else if (byDepartment === null) keys = byEmployee;
    else {
        const allowed = new Set(byDepartment.map((k) => k.toLowerCase()));
        keys = byEmployee.filter((k) => allowed.has(k.toLowerCase()));
    }
    return keys.length > 0 ? [...new Set(keys)] : [NO_MATCH_KEY];
}
