import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Department } from '../domain/department';
import { DepartmentName, InvalidDepartmentNameError } from '../domain/department-name';
import { Email, InvalidEmailError } from '../domain/email';
import { InvalidLoginError, Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { InvalidPersonNameError, PersonName } from '../domain/person-name';
import { Clock } from '../domain/ports/clock.port';
import { DepartmentRepository } from '../domain/ports/department-repository.port';
import { PasswordGenerator } from '../domain/ports/password-generator.port';
import { PasswordHasher } from '../domain/ports/password-hasher.port';
import { UserProfileRepository } from '../domain/ports/user-profile-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';
import { InvalidPasswordHashError } from '../domain/errors';
import { InvalidRoleError, Role } from '../domain/role';
import { User } from '../domain/user';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { ProvisionEmployee } from './provision-employee';

export const MAX_POSITION_LENGTH = 200;
export const MAX_SCRM_EMPLOYEE_ID_LENGTH = 64;

export interface SeedDepartmentEntry {
    id: string;
    name: string;
    /** Id of the parent department: one of the same file or an existing one. */
    parent?: string;
    /** User id (UUID) of the head: an employee of the same file or an existing one. */
    head?: string;
}

export interface SeedUserEntry {
    /** User id (UUID) to create the employee with; generated when omitted. */
    id?: string;
    login: string;
    /** Without a last and first name the entry is a legacy one: a user without a profile. */
    lastName?: string;
    firstName?: string;
    middleName?: string;
    departmentId?: string;
    position?: string;
    email?: string;
    scrmEmployeeId?: string;
    password?: string;
    /** Argon2id hash stored as is (user transfer); excludes `password`. */
    passwordHash?: string;
    /** Defaults to `true`. */
    mustChangePassword?: boolean;
    /** Defaults to `true`. */
    isActive?: boolean;
    /** Raw role names; an unknown one aborts the run before anything is written. */
    roles?: string[];
}

export interface SeedInput {
    departments: SeedDepartmentEntry[];
    users: SeedUserEntry[];
}

export interface SeededUser {
    userId: string;
    login: string;
    fullName?: string;
    email?: string;
    generatedPassword?: string;
}

export interface SeedResult {
    departments: { created: string[]; skipped: string[] };
    users: { created: SeededUser[]; skipped: string[] };
}

export interface SeedHooks {
    /** Runs first inside the write transaction; a rejection leaves the database untouched. */
    beforeWrite?: () => Promise<void>;
    /** Runs last inside the write transaction; a rejection rolls the whole load back. */
    beforeCommit?: (result: SeedResult) => Promise<void>;
}

/** The file is checked as a whole; nothing was written. */
export class SeedValidationError extends Error {
    constructor(readonly problems: string[]) {
        super(`Seed file is invalid:\n- ${problems.join('\n- ')}`);
    }
}

const VALUE_OBJECT_ERRORS = [
    InvalidLoginError,
    InvalidRoleError,
    InvalidPersonNameError,
    InvalidEmailError,
    InvalidDepartmentNameError,
    InvalidPasswordHashError,
];

interface PlannedDepartment {
    id: string;
    name: DepartmentName;
    parent?: string;
    head?: string;
}

interface PlannedUser {
    id: string;
    hasGivenId: boolean;
    login: Login;
    name?: PersonName;
    departmentId?: string;
    position?: string;
    email?: Email;
    scrmEmployeeId?: string;
    roles: Role[];
    password?: string;
    passwordHash?: PasswordHash;
    mustChangePassword: boolean;
    isActive: boolean;
}

interface Credentials {
    passwordHash: PasswordHash;
    generatedPassword?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeUserId(
    raw: string | undefined,
    label: string,
    field: string,
    problems: string[],
): string | undefined {
    const value = blankToUndefined(raw);
    if (value === undefined) return undefined;
    if (!UUID_PATTERN.test(value)) {
        problems.push(`${label}: ${field} must be a user id (UUID), got "${value}"`);
        return undefined;
    }
    return value.toLowerCase();
}

function blankToUndefined(raw: string | undefined): string | undefined {
    const value = raw?.trim();
    return value === undefined || value.length === 0 ? undefined : value;
}

/**
 * Initial load of departments and employees from a file. "Only new" mode: an existing
 * department (by id) or employee (by login) is skipped entirely. Heads are referenced
 * by user id (UUID): an employee of the file (its `id`) or an existing one. The file is validated as a
 * whole and passwords are hashed before the transaction; the writes then happen in one
 * transaction: departments, employees, then heads (managers follow from the department tree).
 */
@Injectable()
export class SeedDirectoryUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly profiles: UserProfileRepository,
        private readonly departments: DepartmentRepository,
        private readonly provision: ProvisionEmployee,
        private readonly hasher: PasswordHasher,
        private readonly generator: PasswordGenerator,
        private readonly clock: Clock,
        private readonly tx: TransactionRunnerPort,
    ) {}

    async execute(input: SeedInput, hooks: SeedHooks = {}): Promise<SeedResult> {
        const problems: string[] = [];
        const plannedDepartments = this.planDepartments(input.departments, problems);
        const plannedUsers = this.planUsers(input.users, problems);

        const existingDepartments = new Set<string>();
        const newDepartments: PlannedDepartment[] = [];
        for (const department of plannedDepartments) {
            if ((await this.departments.findById(department.id)) !== null) {
                existingDepartments.add(department.id);
            } else {
                newDepartments.push(department);
            }
        }
        const newUsers: PlannedUser[] = [];
        for (const user of plannedUsers) {
            const label = `user "${user.login.value}"`;
            const byLogin = await this.users.findByLogin(user.login);
            if (byLogin !== null) {
                if (user.hasGivenId && byLogin.id !== user.id) {
                    problems.push(`${label}: login already exists with another id ${byLogin.id}`);
                }
                continue;
            }
            if (user.hasGivenId && (await this.users.findById(user.id)) !== null) {
                problems.push(`${label}: id ${user.id} already belongs to another user`);
            }
            newUsers.push(user);
        }

        await this.checkReferences({
            plannedDepartments,
            plannedUsers,
            newDepartments,
            newUsers,
            problems,
        });
        if (problems.length > 0) throw new SeedValidationError(problems);

        const credentials = await this.prepareCredentials(newUsers);
        return this.tx.run(async () => {
            await hooks.beforeWrite?.();
            const result = await this.write({
                plannedDepartments,
                plannedUsers,
                newDepartments,
                newUsers,
                credentials,
            });
            await hooks.beforeCommit?.(result);
            return result;
        });
    }

    private planDepartments(
        entries: SeedDepartmentEntry[],
        problems: string[],
    ): PlannedDepartment[] {
        const planned: PlannedDepartment[] = [];
        const ids = new Set<string>();
        const names = new Set<string>();
        for (const entry of entries) {
            const label = `department "${entry.id}"`;
            const id = entry.id.trim();
            if (id.length === 0) problems.push('department: id must not be empty');
            else if (ids.has(id)) problems.push(`${label}: duplicate id`);
            ids.add(id);
            const name = this.guard(label, problems, () => DepartmentName.of(entry.name));
            const parent = blankToUndefined(entry.parent);
            if (parent !== undefined && parent === id) {
                problems.push(`${label}: a department cannot be its own parent`);
            }
            if (name !== undefined) {
                const key = `${parent ?? ''}\u0000${name.value.toLowerCase()}`;
                if (names.has(key)) {
                    problems.push(`${label}: duplicate name "${name.value}" in the same parent`);
                }
                names.add(key);
            }
            const head = normalizeUserId(entry.head, label, 'head', problems);
            if (id.length > 0 && name !== undefined) {
                planned.push({
                    id,
                    name,
                    ...(parent === undefined || parent === id ? {} : { parent }),
                    ...(head === undefined ? {} : { head }),
                });
            }
        }
        return planned;
    }

    private planUsers(entries: SeedUserEntry[], problems: string[]): PlannedUser[] {
        const planned: PlannedUser[] = [];
        const logins = new Set<string>();
        const ids = new Set<string>();
        const emails = new Set<string>();
        for (const entry of entries) {
            const label = `user "${entry.login}"`;
            const login = this.guard(label, problems, () => Login.of(entry.login));
            if (login === undefined) continue;
            if (logins.has(login.value)) problems.push(`${label}: duplicate login`);
            logins.add(login.value);
            const givenId = normalizeUserId(entry.id, label, 'id', problems);
            if (givenId !== undefined) {
                if (ids.has(givenId)) problems.push(`${label}: duplicate id ${givenId}`);
                ids.add(givenId);
            }
            const id = givenId ?? randomUUID();

            const roles = this.guard(label, problems, () => [
                ...new Set((entry.roles ?? []).map((role) => Role.of(role))),
            ]);
            const hasName = entry.lastName !== undefined || entry.firstName !== undefined;
            const name = hasName
                ? this.guard(label, problems, () =>
                      PersonName.of({
                          lastName: entry.lastName ?? '',
                          firstName: entry.firstName ?? '',
                          middleName: entry.middleName,
                      }),
                  )
                : undefined;
            const email = this.guard(label, problems, () => Email.optional(entry.email));
            if (email !== undefined) {
                if (emails.has(email.value))
                    problems.push(`${label}: duplicate email ${email.value}`);
                emails.add(email.value);
            }
            const departmentId = blankToUndefined(entry.departmentId);
            const position = blankToUndefined(entry.position);
            const scrmEmployeeId = blankToUndefined(entry.scrmEmployeeId);
            if (position !== undefined && position.length > MAX_POSITION_LENGTH) {
                problems.push(
                    `${label}: position is longer than ${String(MAX_POSITION_LENGTH)} characters`,
                );
            }
            if (
                scrmEmployeeId !== undefined &&
                scrmEmployeeId.length > MAX_SCRM_EMPLOYEE_ID_LENGTH
            ) {
                problems.push(
                    `${label}: scrmEmployeeId is longer than ${String(MAX_SCRM_EMPLOYEE_ID_LENGTH)} characters`,
                );
            }
            const profileFieldGiven =
                departmentId !== undefined ||
                position !== undefined ||
                email !== undefined ||
                scrmEmployeeId !== undefined ||
                blankToUndefined(entry.middleName) !== undefined;
            if (!hasName && profileFieldGiven) {
                problems.push(`${label}: last name and first name are required for a profile`);
            }
            if (entry.password !== undefined && entry.passwordHash !== undefined) {
                problems.push(`${label}: password and passwordHash are mutually exclusive`);
            }
            const passwordHash =
                entry.passwordHash === undefined
                    ? undefined
                    : this.guard(label, problems, () =>
                          PasswordHash.ofArgon2(entry.passwordHash ?? ''),
                      );
            planned.push({
                id,
                hasGivenId: givenId !== undefined,
                login,
                roles: roles ?? [],
                mustChangePassword: entry.mustChangePassword ?? true,
                isActive: entry.isActive ?? true,
                ...(passwordHash === undefined ? {} : { passwordHash }),
                ...(name === undefined ? {} : { name }),
                ...(departmentId === undefined ? {} : { departmentId }),
                ...(position === undefined ? {} : { position }),
                ...(email === undefined ? {} : { email }),
                ...(scrmEmployeeId === undefined ? {} : { scrmEmployeeId }),
                ...(entry.password === undefined ? {} : { password: entry.password }),
            });
        }
        return planned;
    }

    private async checkReferences(ctx: {
        plannedDepartments: PlannedDepartment[];
        plannedUsers: PlannedUser[];
        newDepartments: PlannedDepartment[];
        newUsers: PlannedUser[];
        problems: string[];
    }): Promise<void> {
        const { problems } = ctx;
        const fileDepartments = new Set(ctx.plannedDepartments.map((d) => d.id));
        const fileUserIds = new Set(ctx.plannedUsers.filter((u) => u.hasGivenId).map((u) => u.id));

        for (const department of ctx.newDepartments) {
            const parent = department.parent;
            if (
                parent !== undefined &&
                !fileDepartments.has(parent) &&
                (await this.departments.findById(parent)) === null
            ) {
                problems.push(`department "${department.id}": unknown parent "${parent}"`);
            }
            if (await this.departments.isNameTaken(department.name, { parentId: parent })) {
                problems.push(
                    `department "${department.id}": name "${department.name.value}" is already taken`,
                );
            }
        }
        this.checkParentCycles(ctx.plannedDepartments, problems);
        const newUserIds = new Set(ctx.newUsers.filter((u) => u.hasGivenId).map((u) => u.id));
        for (const department of ctx.plannedDepartments) {
            const head = department.head;
            if (head === undefined) continue;
            if (newUserIds.has(head)) {
                if (ctx.newUsers.some((u) => u.id === head && !u.isActive)) {
                    problems.push(`department "${department.id}": head "${head}" is dismissed`);
                }
                continue;
            }
            const user = await this.users.findById(head);
            if (user === null) {
                if (!fileUserIds.has(head)) {
                    problems.push(`department "${department.id}": unknown head "${head}"`);
                }
            } else if (!user.isActive) {
                problems.push(`department "${department.id}": head "${head}" is dismissed`);
            }
        }
        for (const user of ctx.newUsers) {
            const label = `user "${user.login.value}"`;
            if (
                user.departmentId !== undefined &&
                !fileDepartments.has(user.departmentId) &&
                (await this.departments.findById(user.departmentId)) === null
            ) {
                problems.push(`${label}: unknown department "${user.departmentId}"`);
            }
            if (user.email !== undefined && (await this.profiles.isEmailTaken(user.email))) {
                problems.push(`${label}: email ${user.email.value} already belongs to an employee`);
            }
        }
    }

    /** Parents inside the file must form a tree: a chain that comes back is rejected. */
    private checkParentCycles(departments: PlannedDepartment[], problems: string[]): void {
        const parentOf = new Map<string, string>();
        for (const d of departments) if (d.parent !== undefined) parentOf.set(d.id, d.parent);
        const reported = new Set<string>();
        for (const start of parentOf.keys()) {
            const seen = new Set<string>([start]);
            let current = parentOf.get(start);
            while (current !== undefined && !seen.has(current)) {
                seen.add(current);
                current = parentOf.get(current);
            }
            if (current === start && !reported.has(start)) {
                for (const id of seen) reported.add(id);
                problems.push(`department "${start}": parent chain forms a cycle`);
            }
        }
    }

    /** New departments ordered so that a parent from the file is written before its children. */
    private parentsFirst(departments: PlannedDepartment[]): PlannedDepartment[] {
        const byId = new Map(departments.map((d) => [d.id, d]));
        const ordered: PlannedDepartment[] = [];
        const placed = new Set<string>();
        const place = (department: PlannedDepartment): void => {
            if (placed.has(department.id)) return;
            placed.add(department.id);
            const parent =
                department.parent === undefined ? undefined : byId.get(department.parent);
            if (parent !== undefined) place(parent);
            ordered.push(department);
        };
        for (const department of departments) place(department);
        return ordered;
    }

    private async prepareCredentials(newUsers: PlannedUser[]): Promise<Map<string, Credentials>> {
        const prepared = new Map<string, Credentials>();
        for (const user of newUsers) {
            prepared.set(user.login.value, await this.prepareUserCredentials(user));
        }
        return prepared;
    }

    private async prepareUserCredentials(user: PlannedUser): Promise<Credentials> {
        if (user.passwordHash !== undefined) return { passwordHash: user.passwordHash };
        if (user.password !== undefined) {
            return { passwordHash: await this.hasher.hash(user.password) };
        }
        const generatedPassword = this.generator.generate();
        return {
            passwordHash: await this.hasher.hashGenerated(generatedPassword),
            generatedPassword,
        };
    }

    private async write(ctx: {
        plannedDepartments: PlannedDepartment[];
        plannedUsers: PlannedUser[];
        newDepartments: PlannedDepartment[];
        newUsers: PlannedUser[];
        credentials: Map<string, Credentials>;
    }): Promise<SeedResult> {
        const result: SeedResult = {
            departments: { created: [], skipped: [] },
            users: { created: [], skipped: [] },
        };
        const createdIds = new Set(ctx.newDepartments.map((d) => d.id));
        const createdDepartments = new Map<string, Department>();
        for (const planned of ctx.plannedDepartments) {
            if (!createdIds.has(planned.id)) result.departments.skipped.push(planned.id);
        }
        for (const planned of this.parentsFirst(ctx.newDepartments)) {
            const department = Department.create({
                id: planned.id,
                name: planned.name,
                ...(planned.parent === undefined ? {} : { parentId: planned.parent }),
            });
            await this.departments.save(department);
            createdDepartments.set(planned.id, department);
        }
        for (const planned of ctx.plannedDepartments) {
            if (createdIds.has(planned.id)) result.departments.created.push(planned.id);
        }

        const newLogins = new Set(ctx.newUsers.map((u) => u.login.value));
        for (const planned of ctx.plannedUsers) {
            if (!newLogins.has(planned.login.value)) {
                result.users.skipped.push(planned.login.value);
                continue;
            }
            const credentials = ctx.credentials.get(planned.login.value);
            if (credentials === undefined) throw new Error('Credentials were not prepared');
            await this.createUser(planned, credentials);
            result.users.created.push(this.toSeededUser(planned, credentials));
        }

        for (const planned of ctx.plannedDepartments) {
            const department = createdDepartments.get(planned.id);
            if (department === undefined || planned.head === undefined) continue;
            await this.lockActiveHead(planned.id, planned.head);
            department.assignHead(planned.head);
            await this.departments.save(department);
        }
        return result;
    }

    private async lockActiveHead(departmentId: string, headUserId: string): Promise<void> {
        const head = await this.users.findByIdForUpdate(headUserId);
        if (head?.isActive !== true) {
            throw new SeedValidationError([
                `department "${departmentId}": head "${headUserId}" is dismissed or missing`,
            ]);
        }
    }

    private toSeededUser(planned: PlannedUser, credentials: Credentials): SeededUser {
        const fullName =
            planned.name === undefined
                ? undefined
                : [planned.name.lastName, planned.name.firstName, planned.name.middleName]
                      .filter((part) => part !== undefined)
                      .join(' ');
        return {
            userId: planned.id,
            login: planned.login.value,
            ...(fullName === undefined ? {} : { fullName }),
            ...(planned.email === undefined ? {} : { email: planned.email.value }),
            ...(credentials.generatedPassword === undefined
                ? {}
                : { generatedPassword: credentials.generatedPassword }),
        };
    }

    private async createUser(planned: PlannedUser, credentials: Credentials): Promise<void> {
        if (planned.name !== undefined) {
            await this.provision.execute({
                userId: planned.id,
                login: planned.login,
                name: planned.name,
                departmentId: planned.departmentId,
                position: planned.position,
                email: planned.email,
                scrmEmployeeId: planned.scrmEmployeeId,
                roles: planned.roles,
                credentials,
                mustChangePassword: planned.mustChangePassword,
                isActive: planned.isActive,
            });
            return;
        }
        const user = User.create({
            id: planned.id,
            login: planned.login,
            passwordHash: credentials.passwordHash,
            mustChangePassword: planned.mustChangePassword,
            isActive: planned.isActive,
            createdAt: this.clock.now(),
        });
        await this.users.save(user);
        if (planned.roles.length > 0) await this.users.assignRoles(user.id, planned.roles);
    }

    private guard<T>(label: string, problems: string[], build: () => T): T | undefined {
        try {
            return build();
        } catch (error) {
            if (VALUE_OBJECT_ERRORS.some((type) => error instanceof type)) {
                problems.push(`${label}: ${(error as Error).message}`);
                return undefined;
            }
            throw error;
        }
    }
}
