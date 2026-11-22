import type { EmployeeKey } from './employee-key.value-object';

export interface OrgDepartment {
    id: string;
    name: string;
}

export interface OrgSnapshotProps {
    departments: readonly OrgDepartment[];
    /** email -> id отдела; ключи приводятся к нижнему регистру. */
    departmentByEmail: ReadonlyMap<string, string>;
}

/** Снимок оргструктуры: отделы и сопоставление email сотрудника -> отдел. */
export class OrgSnapshot {
    readonly departments: readonly OrgDepartment[];
    readonly departmentByEmail: ReadonlyMap<string, string>;

    private constructor(props: OrgSnapshotProps) {
        this.departments = [...props.departments];
        const byEmail = new Map<string, string>();
        for (const [email, departmentId] of props.departmentByEmail) {
            byEmail.set(email.trim().toLowerCase(), departmentId);
        }
        this.departmentByEmail = byEmail;
        Object.freeze(this);
    }

    static create(props: OrgSnapshotProps): OrgSnapshot {
        return new OrgSnapshot(props);
    }

    /** Email (lower-case) всех сотрудников указанных отделов. */
    employeeEmailsOf(departmentIds: readonly string[]): string[] {
        const wanted = new Set(departmentIds);
        const emails: string[] = [];
        for (const [email, departmentId] of this.departmentByEmail) {
            if (wanted.has(departmentId)) emails.push(email);
        }
        return emails;
    }

    /** Отдел сотрудника по email без учёта регистра; `null`, если сопоставления нет. */
    departmentOf(email: string): OrgDepartment | null {
        const departmentId = this.departmentByEmail.get(email.trim().toLowerCase());
        if (departmentId === undefined) return null;
        return this.departments.find((d) => d.id === departmentId) ?? null;
    }

    /**
     * Оргструктура непригодна: нет ни одного сопоставления (или ни один из переданных
     * сотрудников не сопоставлен с отделом). Пустой список сотрудников = весь набор.
     */
    isEmptyFor(employeeKeys: readonly EmployeeKey[]): boolean {
        if (this.departmentByEmail.size === 0) return true;
        if (employeeKeys.length === 0) return false;
        return !employeeKeys.some((key) => this.departmentByEmail.has(key.value));
    }
}
