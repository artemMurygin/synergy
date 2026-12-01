import { vi, type Mock } from 'vitest';
import { InMemoryTransactionRunner } from '../../../database/postgres/testing/in-memory-transaction-runner';
import type { AccessRole } from '../domain/access/access-role';
import type { AuthSession } from '../domain/auth-session';
import { Department } from '../domain/department';
import type { DepartmentName } from '../domain/department-name';
import type { DepartmentView } from '../domain/department-view';
import type { Email } from '../domain/email';
import type { EmployeeProfile } from '../domain/employee-profile';
import type { EmployeeListFilter, EmployeeView } from '../domain/employee-view';
import { PasswordResetRequestAlreadyOpenError } from '../domain/errors';
import type { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import type { PasswordResetRequest } from '../domain/password-reset-request';
import type { PasswordResetRequestView } from '../domain/password-reset-request-view';
import { AdminLock } from '../domain/ports/admin-lock.port';
import type { AuthSessionRepository } from '../domain/ports/auth-session-repository.port';
import { DepartmentRepository } from '../domain/ports/department-repository.port';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { HierarchyQuery } from '../domain/ports/hierarchy-query.port';
import type { OrgDepartmentNode, OrgEmployeeView } from '../domain/org/org-structure-view';
import {
    OrgStructureReaderPort,
    type ListActiveEmployeesQuery,
} from '../domain/ports/org-structure-reader.port';
import { PasswordResetRequestQueryPort } from '../domain/ports/password-reset-request-query.port';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';
import { RoleQuery } from '../domain/ports/role-query.port';
import { RoleRepository } from '../domain/ports/role-repository.port';
import { UserProfileRepository } from '../domain/ports/user-profile-repository.port';
import type { UserRepository } from '../domain/ports/user-repository.port';
import type { Role } from '../domain/role';
import type { User } from '../domain/user';
import type { UserSearch } from '../domain/user-search';

export const NOW = new Date('2026-01-01T00:00:00Z');
export const GRACE_MS = 10_000;
export const REFRESH_TTL_MS = 14 * 24 * 3600 * 1000;

export class FakeUsers implements UserRepository {
    readonly byId = new Map<string, User>();
    readonly roles = new Map<string, Role[]>();
    /** Ids of roles that count as `admin` for users that carry role ids. */
    readonly adminRoleIds = new Set<string>();
    findRoles = vi.fn((userId: string) => Promise.resolve([...(this.roles.get(userId) ?? [])]));
    assignRoles = vi.fn((userId: string, roles: Role[]) => {
        const current = this.roles.get(userId) ?? [];
        this.roles.set(userId, [...new Set([...current, ...roles])]);
        return Promise.resolve();
    });
    replaceRoles = vi.fn((userId: string, roles: Role[]) => {
        this.roles.set(userId, [...new Set(roles)]);
        return Promise.resolve();
    });
    replaceRoleIds = vi.fn((userId: string, roleIds: readonly string[]) => {
        this.byId.get(userId)?.replaceRoleIds(roleIds);
        return Promise.resolve();
    });
    setActive = vi.fn((userId: string, active: boolean) => {
        const user = this.byId.get(userId);
        if (user) {
            if (active) user.activate();
            else user.deactivate();
        }
        return Promise.resolve();
    });
    countActiveAdmins = vi.fn(() =>
        Promise.resolve(
            [...this.byId.values()].filter(
                (u) =>
                    u.isActive &&
                    ((this.roles.get(u.id) ?? []).includes('admin') ||
                        u.roleIds.some((id) => this.adminRoleIds.has(id))),
            ).length,
        ),
    );
    findByLogin = vi.fn((login: Login) =>
        Promise.resolve([...this.byId.values()].find((u) => u.login.equals(login)) ?? null),
    );
    findById = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    findByIdForUpdate = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    save = vi.fn((user: User) => {
        this.byId.set(user.id, user);
        return Promise.resolve();
    });
    hasAny = vi.fn(() => Promise.resolve(this.byId.size > 0));
    existsByLogin = vi.fn((login: Login) =>
        Promise.resolve([...this.byId.values()].some((u) => u.login.equals(login))),
    );
    searchActive = vi.fn((search: UserSearch, limit: number, offset: number) => {
        const needle = search.text?.toLowerCase() ?? '';
        const matched = [...this.byId.values()]
            .filter((u) => u.isActive && u.login.value.includes(needle))
            .map((u) => ({ id: u.id, login: u.login.value, fullName: u.login.value }))
            .sort((a, b) => (a.login < b.login ? -1 : a.login > b.login ? 1 : 0));
        return Promise.resolve({
            items: matched.slice(offset, offset + limit),
            total: matched.length,
        });
    });
}

export class FakeSessions implements AuthSessionRepository {
    readonly byId = new Map<string, AuthSession>();
    findByTokenHash = vi.fn((hash: string) =>
        Promise.resolve(
            [...this.byId.values()].find((s) => s.tokens.some((t) => t.tokenHash === hash)) ?? null,
        ),
    );
    findById = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    findByIdForUpdate = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    save = vi.fn((session: AuthSession) => {
        this.byId.set(session.id, session);
        return Promise.resolve();
    });
    revokeAllForUser = vi.fn((userId: string, exceptSessionId?: string) => {
        for (const s of this.byId.values()) {
            if (s.userId === userId && s.id !== exceptSessionId) s.revoke(NOW);
        }
        return Promise.resolve();
    });
}

export const fakeHasher = {
    hash: vi.fn((plain: string) => Promise.resolve(PasswordHash.of(`hash:${plain}`))),
    hashGenerated: vi.fn((plain: string) => Promise.resolve(PasswordHash.of(`hash:${plain}`))),
    verify: vi.fn((hash: PasswordHash, plain: string) =>
        Promise.resolve(hash.value === `hash:${plain}`),
    ),
    verifyDummy: vi.fn(() => Promise.resolve()),
};

export function fakeTokens(): {
    access: { sign: ReturnType<typeof vi.fn>; verify: ReturnType<typeof vi.fn> };
    refresh: { issue: ReturnType<typeof vi.fn>; hash: ReturnType<typeof vi.fn> };
} {
    let n = 0;
    return {
        access: {
            sign: vi.fn((c: { sub: string; sid: string; mcp: boolean; rol?: Role[] }) => ({
                token: `access:${c.sub}:${c.sid}:${String(c.mcp)}`,
                expiresIn: 900,
            })),
            verify: vi.fn(),
        },
        refresh: {
            issue: vi.fn((expiresAt: Date) => {
                n += 1;
                return {
                    secret: `secret${String(n)}`,
                    token: { id: `rt${String(n)}`, tokenHash: `h:secret${String(n)}`, expiresAt },
                };
            }),
            hash: vi.fn((secret: string) => `h:${secret}`),
        },
    };
}

export const fakeTx = new InMemoryTransactionRunner();
export const fakeClock = { now: (): Date => NOW };
export const fakeSettings = { refreshTtlMs: REFRESH_TTL_MS, refreshGraceMs: GRACE_MS };

export class FakeAdminLock extends AdminLock {
    acquire = vi.fn(() => Promise.resolve());
}

export class FakeProfiles extends UserProfileRepository {
    readonly byUserId = new Map<string, EmployeeProfile>();
    findByUserId = vi.fn((userId: string) => Promise.resolve(this.byUserId.get(userId) ?? null));
    save = vi.fn((profile: EmployeeProfile) => {
        this.byUserId.set(profile.userId, profile);
        return Promise.resolve();
    });
    isEmailTaken = vi.fn((email: Email, exceptUserId?: string) =>
        Promise.resolve(
            [...this.byUserId.values()].some(
                (p) => p.userId !== exceptUserId && p.email?.equals(email) === true,
            ),
        ),
    );
}

export class FakeHierarchy extends HierarchyQuery {
    subordinatesOf = vi.fn((_userId: string, _maxDepth: number) => Promise.resolve<string[]>([]));
    departmentMembers = vi.fn((_userId: string) => Promise.resolve<string[]>([]));
}

export class FakeDepartments extends DepartmentRepository {
    readonly byId = new Map<string, Department>();
    findById = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    save = vi.fn((department: Department) => {
        this.byId.set(department.id, department);
        return Promise.resolve();
    });
    isNameTaken = vi.fn(
        (name: DepartmentName, options: { parentId?: string; exceptId?: string } = {}) =>
            Promise.resolve(
                [...this.byId.values()].some(
                    (d) =>
                        d.id !== options.exceptId &&
                        d.parentId === options.parentId &&
                        d.name.value.toLowerCase() === name.value.toLowerCase(),
                ),
            ),
    );
    constructor(private readonly profiles?: FakeProfiles) {
        super();
    }
    countEmployees = vi.fn((departmentId: string) =>
        Promise.resolve(
            [...(this.profiles?.byUserId.values() ?? [])].filter(
                (p) => p.departmentId === departmentId,
            ).length,
        ),
    );
    clearHeadOf = vi.fn((userId: string) => {
        for (const [id, department] of this.byId) {
            if (department.headUserId === userId) {
                this.byId.set(
                    id,
                    Department.restore({
                        id: department.id,
                        name: department.name,
                        parentId: department.parentId,
                        headUserId: undefined,
                    }),
                );
            }
        }
        return Promise.resolve();
    });
    delete = vi.fn((id: string) => {
        this.byId.delete(id);
        return Promise.resolve();
    });
}

/** In-memory read model joined from the fake repositories. */
export class FakeEmployeeQuery extends EmployeeQuery {
    constructor(
        private readonly users: FakeUsers,
        private readonly profiles: FakeProfiles,
        private readonly departments: FakeDepartments,
        private readonly roleStore?: FakeRoles,
    ) {
        super();
    }

    private roleRefs(userId: string): { id: string; name: string }[] {
        const legacy = (this.users.roles.get(userId) ?? []).map((role) => ({
            id: role,
            name: role,
        }));
        const assigned = (this.users.byId.get(userId)?.roleIds ?? []).map((id) => ({
            id,
            name: this.roleStore?.byId.get(id)?.name.value ?? id,
        }));
        return [...legacy, ...assigned];
    }

    private view(userId: string): EmployeeView | null {
        const user = this.users.byId.get(userId);
        if (user === undefined) return null;
        const profile = this.profiles.byUserId.get(userId);
        const department =
            profile?.departmentId === undefined
                ? undefined
                : this.departments.byId.get(profile.departmentId);
        const name = profile?.name;
        return {
            id: user.id,
            login: user.login.value,
            isActive: user.isActive,
            mustChangePassword: user.mustChangePassword,
            fullName:
                name === undefined
                    ? user.login.value
                    : [name.lastName, name.firstName, name.middleName]
                          .filter((part) => part !== undefined)
                          .join(' '),
            lastName: name?.lastName ?? null,
            firstName: name?.firstName ?? null,
            middleName: name?.middleName ?? null,
            position: profile?.position ?? null,
            email: profile?.email?.value ?? null,
            scrmEmployeeId: profile?.scrmEmployeeId ?? null,
            department:
                department === undefined
                    ? null
                    : { id: department.id, name: department.name.value },
            roles: this.roleRefs(userId),
            managerId: this.managerRef(userId)?.id ?? null,
            manager: this.managerRef(userId),
        };
    }

    /** Nearest head up the department tree, not the employee himself (like the SQL query). */
    private managerRef(userId: string): { id: string; fullName: string } | null {
        const visited = new Set<string>();
        let current = this.departments.byId.get(
            this.profiles.byUserId.get(userId)?.departmentId ?? '',
        );
        let managerId: string | undefined;
        while (current !== undefined && !visited.has(current.id)) {
            visited.add(current.id);
            if (current.headUserId !== undefined && current.headUserId !== userId) {
                managerId = current.headUserId;
                break;
            }
            current = this.departments.byId.get(current.parentId ?? '');
        }
        if (managerId === undefined) return null;
        const manager = this.users.byId.get(managerId);
        const name = this.profiles.byUserId.get(managerId)?.name;
        const fullName =
            name === undefined
                ? (manager?.login.value ?? '')
                : [name.lastName, name.firstName, name.middleName]
                      .filter((part) => part !== undefined)
                      .join(' ');
        return { id: managerId, fullName };
    }

    list = vi.fn((filter: EmployeeListFilter) => {
        const needle = filter.search?.toLowerCase();
        const all = [...this.users.byId.keys()]
            .map((id) => this.view(id))
            .filter((v): v is EmployeeView => v !== null)
            .filter((v) => filter.isActive === undefined || v.isActive === filter.isActive)
            .filter(
                (v) =>
                    filter.departmentId === undefined || v.department?.id === filter.departmentId,
            )
            .filter(
                (v) =>
                    needle === undefined ||
                    [v.login, v.fullName, v.email ?? ''].some((f) =>
                        f.toLowerCase().includes(needle),
                    ),
            )
            .sort((a, b) => a.fullName.localeCompare(b.fullName));
        const offset = (filter.page - 1) * filter.limit;
        return Promise.resolve({
            items: all.slice(offset, offset + filter.limit),
            total: all.length,
        });
    });
    findById = vi.fn((userId: string) => Promise.resolve(this.view(userId)));
    listDepartments = vi.fn(() => {
        const views = [...this.departments.byId.values()]
            .map((d) => this.departmentView(d.id))
            .filter((v): v is DepartmentView => v !== null)
            .sort((a, b) => a.name.localeCompare(b.name));
        return Promise.resolve(views);
    });
    findDepartmentById = vi.fn((id: string) => Promise.resolve(this.departmentView(id)));

    private departmentView(id: string): DepartmentView | null {
        const department = this.departments.byId.get(id);
        if (department === undefined) return null;
        const head = department.headUserId === undefined ? null : this.view(department.headUserId);
        return {
            id: department.id,
            name: department.name.value,
            parentId: department.parentId ?? null,
            head:
                head === null
                    ? null
                    : {
                          id: head.id,
                          login: head.login,
                          fullName: head.fullName,
                          isActive: head.isActive,
                      },
            employeeCount: [...this.profiles.byUserId.values()].filter((p) => p.departmentId === id)
                .length,
        };
    }
}

/** In-memory password reset requests; a second open request of an employee conflicts like the unique index. */
export class FakePasswordResetRequests extends PasswordResetRequestRepositoryPort {
    readonly byId = new Map<string, PasswordResetRequest>();
    findOpenByUserIdForUpdate = vi.fn((userId: string) =>
        Promise.resolve(
            [...this.byId.values()].find((r) => r.userId === userId && r.status === 'open') ?? null,
        ),
    );
    findByIdForUpdate = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    save = vi.fn((request: PasswordResetRequest) => {
        const conflict =
            request.status === 'open' &&
            [...this.byId.values()].some(
                (r) => r.id !== request.id && r.userId === request.userId && r.status === 'open',
            );
        if (conflict) return Promise.reject(new PasswordResetRequestAlreadyOpenError());
        this.byId.set(request.id, request);
        return Promise.resolve();
    });
}

/** In-memory read model joined from the fake requests and the fake employee query. */
export class FakePasswordResetRequestQuery extends PasswordResetRequestQueryPort {
    constructor(
        private readonly requests: FakePasswordResetRequests,
        private readonly employees: FakeEmployeeQuery,
    ) {
        super();
    }

    private async view(request: PasswordResetRequest): Promise<PasswordResetRequestView | null> {
        const employee = await this.employees.findById(request.userId);
        if (employee === null) return null;
        return {
            id: request.id,
            status: request.status,
            employee: {
                id: employee.id,
                login: employee.login,
                fullName: employee.fullName,
                department: employee.department,
            },
            comment: request.comment?.value ?? null,
            createdAt: request.createdAt,
            lastRequestedAt: request.lastRequestedAt,
            closedAt: request.closedAt,
        };
    }

    listOpen = vi.fn(async (filter: { limit: number; offset: number; employeeId?: string }) => {
        const open = [...this.requests.byId.values()]
            .filter((r) => r.status === 'open')
            .filter((r) => filter.employeeId === undefined || r.userId === filter.employeeId)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        const views: PasswordResetRequestView[] = [];
        for (const request of open.slice(filter.offset, filter.offset + filter.limit)) {
            const view = await this.view(request);
            if (view !== null) views.push(view);
        }
        return { items: views, total: open.length };
    });
    findById = vi.fn(async (id: string) => {
        const request = this.requests.byId.get(id);
        return request === undefined ? null : await this.view(request);
    });
}

/** In-memory roles: repository and assignment-count query over one store. */
export class FakeRoles extends RoleRepository {
    readonly byId = new Map<string, AccessRole>();
    /** Number of assignments per role id. */
    readonly assignments = new Map<string, number>();
    save = vi.fn((role: AccessRole) => {
        this.byId.set(role.id, role);
        return Promise.resolve();
    });
    findById = vi.fn((id: string) => Promise.resolve(this.byId.get(id) ?? null));
    findByIds = vi.fn((ids: readonly string[]) =>
        Promise.resolve(ids.flatMap((id) => this.byId.get(id) ?? [])),
    );
    findByNameKey = vi.fn((key: string) =>
        Promise.resolve([...this.byId.values()].find((r) => r.name.key === key) ?? null),
    );
    delete = vi.fn((id: string) => {
        this.byId.delete(id);
        return Promise.resolve();
    });
}

export class FakeRoleQuery extends RoleQuery {
    constructor(
        private readonly roles: FakeRoles,
        /** When given, users carrying a role id count as assignments too. */
        private readonly users?: FakeUsers,
    ) {
        super();
    }

    private assigned(id: string): number {
        const carried = [...(this.users?.byId.values() ?? [])].filter((u) =>
            u.roleIds.includes(id),
        ).length;
        return (this.roles.assignments.get(id) ?? 0) + carried;
    }
    list = vi.fn(() =>
        Promise.resolve(
            [...this.roles.byId.values()]
                .sort((a, b) => a.name.value.localeCompare(b.name.value))
                .map((role) => ({
                    role,
                    assignmentCount: this.assigned(role.id),
                })),
        ),
    );
    countAssignments = vi.fn((id: string) => Promise.resolve(this.assigned(id)));
    findForUser = vi.fn(() => Promise.resolve([] as AccessRole[]));
}

export class FakeOrgStructureReader extends OrgStructureReaderPort {
    readonly headed = new Map<string, OrgDepartmentNode[]>();
    readonly employees: OrgEmployeeView[] = [];
    readonly knownDepartmentIds = new Set<string>();

    findHeadedSubtrees: Mock<OrgStructureReaderPort['findHeadedSubtrees']> = vi.fn(
        (userId: string) => Promise.resolve(this.headed.get(userId) ?? []),
    );

    listActiveEmployees: Mock<OrgStructureReaderPort['listActiveEmployees']> = vi.fn(
        (query: ListActiveEmployeesQuery) => {
            const words = (query.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
            const matched = this.employees
                .filter(
                    (e) => e.department !== null && query.departmentIds.includes(e.department.id),
                )
                .filter((e) => e.id !== query.excludedUserId)
                .filter((e) =>
                    words.every((word) => `${e.fullName} ${e.login}`.toLowerCase().includes(word)),
                )
                .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'));
            return Promise.resolve({
                employees: matched.slice(query.offset, query.offset + query.limit),
                total: matched.length,
            });
        },
    );

    findActiveMemberIds: Mock<OrgStructureReaderPort['findActiveMemberIds']> = vi.fn(
        (departmentIds: string[]) =>
            Promise.resolve({
                memberIds: this.employees
                    .filter((e) => e.department !== null && departmentIds.includes(e.department.id))
                    .map((e) => e.id),
                unknownDepartmentIds: departmentIds.filter(
                    (id) => !this.knownDepartmentIds.has(id),
                ),
            }),
    );
}
