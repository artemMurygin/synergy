import type { EmployeeKey } from './employee-key.value-object';

export interface OrgDepartment {
    id: string;
    name: string;
    /** Руководитель отдела (id пользователя); `null`, если не назначен. */
    headUserId: string | null;
    /** Родительский отдел; `null` для корневого. */
    parentId: string | null;
}

export interface OrgEmployee {
    userId: string;
    fullName: string;
    email: string | null;
    departmentId: string | null;
    isActive: boolean;
}

export interface OrgSnapshotProps {
    departments: readonly OrgDepartment[];
    employees: readonly OrgEmployee[];
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Снимок оргструктуры: отделы, сотрудники (включая без email и уволенных) и сопоставление email -> отдел. */
export class OrgSnapshot {
    readonly departments: readonly OrgDepartment[];
    readonly employees: readonly OrgEmployee[];
    /** email (нижний регистр, без пробелов) -> id отдела; выводится из `employees`. */
    readonly departmentByEmail: ReadonlyMap<string, string>;

    private constructor(props: OrgSnapshotProps) {
        this.departments = [...props.departments];
        this.employees = props.employees.map((e) => Object.freeze({ ...e }));
        const byEmail = new Map<string, string>();
        for (const employee of this.employees) {
            const email = employee.email === null ? '' : normalizeEmail(employee.email);
            if (email !== '' && employee.departmentId !== null) {
                byEmail.set(email, employee.departmentId);
            }
        }
        this.departmentByEmail = byEmail;
        Object.freeze(this);
    }

    static create(props: OrgSnapshotProps): OrgSnapshot {
        return new OrgSnapshot(props);
    }

    /** Сотрудник по id пользователя; `null`, если такого нет. */
    findEmployee(userId: string): OrgEmployee | null {
        return this.employees.find((e) => e.userId === userId) ?? null;
    }

    /** Все сотрудники указанных отделов (включая без email и уволенных). */
    employeesOf(departmentIds: readonly string[]): OrgEmployee[] {
        const wanted = new Set(departmentIds);
        return this.employees.filter((e) => e.departmentId !== null && wanted.has(e.departmentId));
    }

    /** Число активных сотрудников указанных отделов без email. */
    activeWithoutEmailCount(departmentIds: readonly string[]): number {
        return this.employeesOf(departmentIds).filter(
            (e) => e.isActive && (e.email === null || e.email.trim() === ''),
        ).length;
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
