import { z } from 'zod';
import { paginationQuerySchema } from '../../../../shared/http/pagination.schema';
import { MAX_ROLE_NAME_LENGTH } from '../../domain/access/role-name';
import { MAX_DEPARTMENT_NAME_LENGTH } from '../../domain/department-name';
import { Email, MAX_EMAIL_LENGTH } from '../../domain/email';
import type { EmployeeView } from '../../domain/employee-view';
import { MAX_LOGIN_LENGTH } from '../../domain/login';
import { MAX_PERSON_NAME_PART_LENGTH } from '../../domain/person-name';
import type { DepartmentView } from '../../domain/department-view';
import type { RoleView } from '../../domain/role-view';
import type { PasswordResetRequestView } from '../../domain/password-reset-request-view';
import type { PasswordResetRequestStatus } from '../../domain/password-reset-request-status';

export const MAX_EMPLOYEE_SEARCH_LENGTH = 100;
export const MAX_POSITION_LENGTH = 200;
export const MAX_SCRM_EMPLOYEE_ID_LENGTH = 64;
export const MAX_ROLES_PER_EMPLOYEE = 100;
export const MAX_ROLE_DESCRIPTION_LENGTH = 1000;

const id = z.uuid();
/** Department ids are opaque: seeded departments keep their text ids ("dev"), API ones are UUIDs. */
export const MAX_DEPARTMENT_ID_LENGTH = 64;
export const departmentIdSchema = z.string().min(1).max(MAX_DEPARTMENT_ID_LENGTH);
/** A department reference: an empty string means "none", like in the profile patch of the domain. */
const optionalId = z.union([departmentIdSchema, z.literal('')]);

const requiredName = z.string().trim().min(1).max(MAX_PERSON_NAME_PART_LENGTH);
const middleName = z.string().trim().max(MAX_PERSON_NAME_PART_LENGTH);
const position = z.string().trim().max(MAX_POSITION_LENGTH);
const scrmEmployeeId = z.string().trim().max(MAX_SCRM_EMPLOYEE_ID_LENGTH);
/** The format rules are the ones of the Email value object, so the domain never rejects what passed here. */
const email = z
    .string()
    .max(MAX_EMAIL_LENGTH)
    .refine((value) => {
        try {
            Email.optional(value);
            return true;
        } catch {
            return false;
        }
    }, 'Invalid email');

export const idParamSchema = id;

const isActiveParam = z.enum(['true', 'false']).transform((value) => value === 'true');

export const listEmployeesQuerySchema = paginationQuerySchema.extend({
    search: z.string().trim().max(MAX_EMPLOYEE_SEARCH_LENGTH).optional(),
    departmentId: departmentIdSchema.optional(),
    isActive: isActiveParam.optional(),
});
export type ListEmployeesQuery = z.infer<typeof listEmployeesQuerySchema>;

export const listPasswordResetRequestsQuerySchema = paginationQuerySchema.extend({
    employeeId: id.optional(),
});
export type ListPasswordResetRequestsQuery = z.infer<typeof listPasswordResetRequestsQuerySchema>;

export const createEmployeeBodySchema = z.object({
    login: z.string().trim().min(1).max(MAX_LOGIN_LENGTH),
    lastName: requiredName,
    firstName: requiredName,
    middleName: middleName.optional(),
    departmentId: optionalId.optional(),
    position: position.optional(),
    email: email.optional(),
    scrmEmployeeId: scrmEmployeeId.optional(),
    /** The manager is derived from the department tree; sending the field is a 400. */
    managerId: z.never().optional(),
    roleIds: z.array(id).max(MAX_ROLES_PER_EMPLOYEE).optional(),
});
export type CreateEmployeeBody = z.infer<typeof createEmployeeBodySchema>;

/**
 * An omitted field stays as is; an empty string or null clears an optional one. Unknown keys,
 * the login among them, are dropped: the login is not editable.
 */
export const updateEmployeeBodySchema = z.object({
    lastName: requiredName.optional(),
    firstName: requiredName.optional(),
    middleName: middleName.nullable().optional(),
    departmentId: optionalId.nullable().optional(),
    position: position.nullable().optional(),
    email: email.nullable().optional(),
    scrmEmployeeId: scrmEmployeeId.nullable().optional(),
    managerId: z.never().optional(),
});
export type UpdateEmployeeBody = z.infer<typeof updateEmployeeBodySchema>;

/** Role ids of the whole set; the existence of every id is checked by the use case (ROLE_NOT_FOUND). */
export const replaceRolesBodySchema = z.object({
    roleIds: z.array(id).max(MAX_ROLES_PER_EMPLOYEE),
});
export type ReplaceRolesBody = z.infer<typeof replaceRolesBodySchema>;

const roleNameField = z.string().trim().min(1).max(MAX_ROLE_NAME_LENGTH);
const roleDescription = z.string().max(MAX_ROLE_DESCRIPTION_LENGTH);
/**
 * A grant as it arrives: the permission and the scope are checked against the catalog by the
 * domain (PERMISSION_UNKNOWN, PERMISSION_SCOPE_INVALID), so the schema keeps them open strings.
 */
const grantSchema = z.object({
    permission: z.string().min(1),
    scope: z.string().nullable().optional(),
});

export const createRoleBodySchema = z.object({
    name: roleNameField,
    description: roleDescription.default(''),
    grants: z.array(grantSchema).default([]),
});
export type CreateRoleBody = z.infer<typeof createRoleBodySchema>;

/** The grants, when present, replace the whole set. */
export const updateRoleBodySchema = z.object({
    name: roleNameField.optional(),
    description: roleDescription.optional(),
    grants: z.array(grantSchema).optional(),
});
export type UpdateRoleBody = z.infer<typeof updateRoleBodySchema>;

/** The wire shape of a role: an explicit list of fields. */
export type RoleResponse = RoleView;

export function toRoleResponse(role: RoleView): RoleResponse {
    return {
        id: role.id,
        name: role.name,
        description: role.description,
        system: role.system,
        grants: role.grants.map((grant) =>
            grant.scope === undefined
                ? { permission: grant.permission }
                : { permission: grant.permission, scope: grant.scope },
        ),
        permissionCount: role.permissionCount,
        employeeCount: role.employeeCount,
    };
}

const departmentName = z.string().trim().min(1).max(MAX_DEPARTMENT_NAME_LENGTH);

export const createDepartmentBodySchema = z.object({
    name: departmentName,
    headUserId: id.nullable().optional(),
});
export type CreateDepartmentBody = z.infer<typeof createDepartmentBodySchema>;

export const updateDepartmentBodySchema = z.object({
    name: departmentName.optional(),
    headUserId: id.nullable().optional(),
});
export type UpdateDepartmentBody = z.infer<typeof updateDepartmentBodySchema>;

/** The wire shape of an employee: an explicit list of fields, so nothing internal can leak. */
export type EmployeeResponse = Omit<EmployeeView, 'mustChangePassword'>;

export interface DepartmentResponse {
    id: string;
    name: string;
    parentId: string | null;
    head: { id: string; fullName: string; isActive: boolean } | null;
    employeeCount: number;
}

export function toEmployeeResponse(employee: EmployeeView): EmployeeResponse {
    return {
        id: employee.id,
        login: employee.login,
        lastName: employee.lastName,
        firstName: employee.firstName,
        middleName: employee.middleName,
        fullName: employee.fullName,
        department: employee.department,
        position: employee.position,
        email: employee.email,
        scrmEmployeeId: employee.scrmEmployeeId,
        roles: employee.roles,
        managerId: employee.managerId,
        manager: employee.manager,
        isActive: employee.isActive,
    };
}

export function toDepartmentResponse(department: DepartmentView): DepartmentResponse {
    return {
        id: department.id,
        name: department.name,
        parentId: department.parentId,
        head:
            department.head === null
                ? null
                : {
                      id: department.head.id,
                      fullName: department.head.fullName,
                      isActive: department.head.isActive,
                  },
        employeeCount: department.employeeCount,
    };
}

/** The wire shape of a password reset request; `status` and `closedAt` only for a closed one. */
export interface PasswordResetRequestResponse {
    id: string;
    employee: {
        id: string;
        login: string;
        fullName: string;
        department: { id: string; name: string } | null;
    };
    comment: string | null;
    createdAt: string;
    lastRequestedAt: string;
    status?: PasswordResetRequestStatus;
    closedAt?: string | null;
}

export function toPasswordResetRequestResponse(
    view: PasswordResetRequestView,
    options: { withStatus?: boolean } = {},
): PasswordResetRequestResponse {
    return {
        id: view.id,
        employee: {
            id: view.employee.id,
            login: view.employee.login,
            fullName: view.employee.fullName,
            department:
                view.employee.department === null
                    ? null
                    : { id: view.employee.department.id, name: view.employee.department.name },
        },
        comment: view.comment,
        createdAt: view.createdAt.toISOString(),
        lastRequestedAt: view.lastRequestedAt.toISOString(),
        ...(options.withStatus === true
            ? { status: view.status, closedAt: view.closedAt?.toISOString() ?? null }
            : {}),
    };
}
