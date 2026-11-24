import { BaseError } from '../../../../shared/errors';

export const AccessErrorCode = {
    PermissionUnknown: 'PERMISSION_UNKNOWN',
    PermissionScopeInvalid: 'PERMISSION_SCOPE_INVALID',
    RoleSystemProtected: 'ROLE_SYSTEM_PROTECTED',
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
