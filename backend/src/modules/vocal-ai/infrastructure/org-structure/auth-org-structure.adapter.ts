import { Inject, Injectable, Optional } from '@nestjs/common';
import { ListDepartmentsUseCase } from '../../../auth/application/list-departments.use-case';
import { ListEmployeesUseCase } from '../../../auth/application/list-employees.use-case';
import { OrgSnapshot, type OrgEmployee } from '../../domain/analytics/org-snapshot';
import type { OrgStructurePort } from '../../domain/ports/org-structure.port';

export const ORG_STRUCTURE_NOW = Symbol('ORG_STRUCTURE_NOW');

const CACHE_TTL_MS = 5 * 60_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 1000;

/** Оргструктура из модуля `auth`: отделы и все сотрудники, кэш на 5 минут. */
@Injectable()
export class AuthOrgStructureAdapter implements OrgStructurePort {
    private cached: { snapshot: OrgSnapshot; expiresAt: number } | null = null;
    private inflight: Promise<OrgSnapshot> | null = null;

    constructor(
        @Inject(ListEmployeesUseCase)
        private readonly employees: Pick<ListEmployeesUseCase, 'execute'>,
        @Inject(ListDepartmentsUseCase)
        private readonly departments: Pick<ListDepartmentsUseCase, 'execute'>,
        @Optional() @Inject(ORG_STRUCTURE_NOW) private readonly now: () => number = Date.now,
    ) {}

    async snapshot(): Promise<OrgSnapshot> {
        if (this.cached && this.now() < this.cached.expiresAt) return this.cached.snapshot;
        this.inflight ??= this.load().finally(() => {
            this.inflight = null;
        });
        return this.inflight;
    }

    private async load(): Promise<OrgSnapshot> {
        const departments = await this.departments.execute();
        const employees: OrgEmployee[] = [];
        let seen = 0;
        for (let page = 1; page <= MAX_PAGES; page++) {
            const result = await this.employees.execute({ page, limit: PAGE_SIZE });
            for (const employee of result.items) {
                const email = employee.email?.trim().toLowerCase();
                employees.push({
                    userId: employee.id,
                    fullName: employee.fullName,
                    email: email === undefined || email === '' ? null : email,
                    departmentId: employee.department?.id ?? null,
                    isActive: employee.isActive,
                });
            }
            seen += result.items.length;
            if (result.items.length === 0 || seen >= result.total) break;
        }
        const snapshot = OrgSnapshot.create({
            departments: departments.map((d) => ({
                id: d.id,
                name: d.name,
                headUserId: d.head?.id ?? null,
                parentId: d.parentId,
            })),
            employees,
        });
        this.cached = { snapshot, expiresAt: this.now() + CACHE_TTL_MS };
        return snapshot;
    }
}
