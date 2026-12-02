import { CallFilter } from '../../domain/analytics/call-filter.value-object';
import type { CallFilterProps } from '../../domain/analytics/call-filter.value-object';
import type { EmployeeCandidate, LookupItem } from '../../domain/analytics/analytics-results';
import {
    EmployeeKey,
    NO_MATCH_EMPLOYEE_KEY,
} from '../../domain/analytics/employee-key.value-object';
import { FilterEcho } from '../../domain/analytics/filter-echo';
import type { CallAnalyticsQueryPort } from '../../domain/ports/call-analytics-query.port';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';
import type { OrgSnapshot } from '../../domain/analytics/org-snapshot';
import { UnlinkedEmployees } from '../../domain/analytics/unlinked-employees';
import type { UnlinkedEmployee } from '../../domain/analytics/unlinked-employees';

/** Фильтр от агента: сотрудники и отделы ещё в виде id, ФИО/managerId и id/названий. */
export type ResolveCallFilterInput = Omit<
    CallFilterProps,
    'employeeKeys' | 'excludedEmployeeKeys'
> & {
    employeeIds?: string[];
    employees?: string[];
    departments?: string[];
    excludeMe?: boolean;
};

export type ResolveCallFilterResult =
    | { kind: 'ok'; filter: CallFilter; echo: FilterEcho; unlinked: UnlinkedEmployees }
    | { kind: 'ambiguous'; name: string; candidates: EmployeeCandidate[] }
    | { kind: 'not_found'; what: string; values: string[] }
    | { kind: 'org_structure_missing' }
    | { kind: 'no_linked_employees'; unlinked: UnlinkedEmployees };

const CANDIDATES_LIMIT = 10;
const LOOKUP_LIMIT = 20;

type ReferenceKind = 'metric' | 'tag' | 'summary_type';
type Failure = Exclude<ResolveCallFilterResult, { kind: 'ok' }>;

const normalizeEmail = (email: string): string => email.trim().toLowerCase();
const norm = (s: string): string => s.trim().toLowerCase().replaceAll('ё', 'е');

export class ResolveCallFilterUseCase {
    constructor(
        private readonly query: CallAnalyticsQueryPort,
        private readonly org: OrgStructurePort,
    ) {}

    async execute(
        input: ResolveCallFilterInput,
        actorUserId: string,
    ): Promise<ResolveCallFilterResult> {
        const { employeeIds, employees, departments, excludeMe, ...rest } = input;

        const needsSnapshot =
            (employeeIds?.length ?? 0) > 0 || (departments?.length ?? 0) > 0 || excludeMe === true;
        const snapshot = needsSnapshot ? await this.org.snapshot() : null;

        const departmentStep = await this.resolveDepartments(departments ?? [], snapshot);
        if ('kind' in departmentStep) return departmentStep;

        const idStep = await this.resolveEmployeeIds(
            employeeIds ?? [],
            snapshot,
            departmentStep.known,
        );
        if ('kind' in idStep) return idStep;

        const nameStep = await this.resolveEmployees(employees ?? []);
        if ('kind' in nameStep) return nameStep;

        const unlinked = UnlinkedEmployees.create({
            employees: idStep.unlinked,
            departmentsWithoutEmailCount: departmentStep.withoutEmailCount,
        });
        const askedByIdOrDepartment = (employeeIds?.length ?? 0) + (departments?.length ?? 0) > 0;
        const nobodyLinked =
            idStep.keys.length === 0 &&
            (departmentStep.keys?.length ?? 0) === 0 &&
            ((departments?.length ?? 0) > 0 || nameStep.keys === null);
        if (askedByIdOrDepartment && nobodyLinked) return { kind: 'no_linked_employees', unlinked };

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

        const groupAsked = (employeeIds?.length ?? 0) > 0 || nameStep.keys !== null;
        const groupKeys = groupAsked ? [...idStep.keys, ...(nameStep.keys ?? [])] : null;
        const keys = combineKeys(groupKeys, departmentStep.keys);
        const excluded = excludeMe === true ? excludedKeyOf(snapshot, actorUserId) : [];
        const filter = CallFilter.create({
            ...rest,
            employeeKeys: keys.map((k) => new EmployeeKey(k)),
            excludedEmployeeKeys: excluded.map((k) => new EmployeeKey(k)),
        });
        const echo = FilterEcho.create({
            employees: [...idStep.names, ...nameStep.names],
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
        return { kind: 'ok', filter, echo, unlinked };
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

    /** Отделы раскрываются в email сотрудников; known - email из звонков (если уже запрашивали). */
    private async resolveDepartments(
        values: readonly string[],
        snapshot: OrgSnapshot | null,
    ): Promise<
        | {
              keys: string[] | null;
              names: string[];
              withoutEmailCount: number;
              known: ReadonlySet<string> | null;
          }
        | Failure
    > {
        if (values.length === 0 || snapshot === null) {
            return { keys: null, names: [], withoutEmailCount: 0, known: null };
        }
        const knownList = await this.query.knownEmployeeKeys([
            ...snapshot.departmentByEmail.keys(),
        ]);
        if (knownList.length === 0) return { kind: 'org_structure_missing' };
        const known = new Set(knownList.map(normalizeEmail));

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
        return {
            keys: snapshot.employeeEmailsOf(ids).filter((email) => known.has(email)),
            names,
            withoutEmailCount: snapshot.activeWithoutEmailCount(ids),
            known,
        };
    }

    private async resolveEmployeeIds(
        ids: readonly string[],
        snapshot: OrgSnapshot | null,
        knownFromDepartments: ReadonlySet<string> | null,
    ): Promise<{ keys: string[]; names: string[]; unlinked: UnlinkedEmployee[] } | Failure> {
        if (ids.length === 0 || snapshot === null) return { keys: [], names: [], unlinked: [] };
        const found = [...new Set(ids)].map((id) => ({ id, employee: snapshot.findEmployee(id) }));
        const missing = found.filter((f) => f.employee === null).map((f) => f.id);
        if (missing.length > 0) return { kind: 'not_found', what: 'employee', values: missing };

        const withEmail = found.flatMap(({ id, employee }) => {
            if (employee === null) return [];
            const email = employee.email === null ? '' : normalizeEmail(employee.email);
            return [{ id, name: employee.fullName, email }];
        });
        const emails = withEmail.map((e) => e.email).filter((e) => e !== '');
        const known =
            knownFromDepartments ??
            new Set((await this.query.knownEmployeeKeys(emails)).map(normalizeEmail));

        const keys: string[] = [];
        const unlinked: UnlinkedEmployee[] = [];
        for (const { id, name, email } of withEmail) {
            if (email === '') unlinked.push({ id, name, reason: 'no_email' });
            else if (!known.has(email)) unlinked.push({ id, name, reason: 'email_not_in_calls' });
            else keys.push(email);
        }
        return { keys, names: withEmail.map((e) => e.name), unlinked };
    }

    private async findReference(kind: ReferenceKind, id: string): Promise<LookupItem | undefined> {
        if (kind === 'metric') {
            const found = await this.query.findMetricCandidates(id, undefined, 'all', LOOKUP_LIMIT);
            const metric = found.find((m) => m.metricId === id);
            return metric === undefined
                ? undefined
                : { id, name: metric.title, kind: 'metric' as const };
        }
        const items = await this.query.lookupReference(kind, id, undefined, LOOKUP_LIMIT);
        return items.find((i: LookupItem) => i.id === id);
    }

    private async resolveReference(
        kind: ReferenceKind,
        ids: readonly string[],
    ): Promise<{ names: string[] } | Failure> {
        const names: string[] = [];
        const missing: string[] = [];
        for (const id of ids) {
            const item = await this.findReference(kind, id);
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
    return keys.length > 0 ? [...new Set(keys)] : [NO_MATCH_EMPLOYEE_KEY];
}

/** Email пользователя запуска; пусто, если он не найден или без email. */
function excludedKeyOf(snapshot: OrgSnapshot | null, userId: string): string[] {
    const email = snapshot?.findEmployee(userId)?.email;
    if (email === undefined || email === null || email.trim() === '') return [];
    return [normalizeEmail(email)];
}
