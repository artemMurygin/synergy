import { BaseError } from '../../../../shared/errors';

export const AccessErrorCode = {
    PermissionUnknown: 'PERMISSION_UNKNOWN',
    PermissionScopeInvalid: 'PERMISSION_SCOPE_INVALID',
    RoleSystemProtected: 'ROLE_SYSTEM_PROTECTED',
    RoleNotFound: 'ROLE_NOT_FOUND',
    RoleNameTaken: 'ROLE_NAME_TAKEN',
    RoleInUse: 'ROLE_IN_USE',
} as const;

export class PermissionUnknownError extends BaseError {
    readonly code = AccessErrorCode.PermissionUnknown;

    constructor(permission: string) {
        super(`Unknown permission: ${permission}`);
    }
}

export class PermissionScopeInvalidError extends BaseError {
    readonly code = AccessErrorCode.PermissionScopeInvalid;
}

export class RoleSystemProtectedError extends BaseError {
    readonly code = AccessErrorCode.RoleSystemProtected;

    constructor() {
        super('System role is protected from this change');
    }
}

export class RoleNotFoundError extends BaseError {
    readonly code = AccessErrorCode.RoleNotFound;

    constructor() {
        super('Role not found');
    }
}

export class RoleNameTakenError extends BaseError {
    readonly code = AccessErrorCode.RoleNameTaken;

    constructor() {
        super('Role name is already taken');
    }
}

/** The role is still assigned; `assignmentCount` is returned to the caller. */
export class RoleInUseError extends BaseError {
    readonly code = AccessErrorCode.RoleInUse;

    constructor(readonly assignmentCount: number) {
        super(`Role is assigned to ${String(assignmentCount)} employee(s)`, undefined, {
            assignmentCount,
        });
    }
}
