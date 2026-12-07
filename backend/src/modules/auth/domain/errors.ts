import { BaseError } from '../../../shared/errors';

export const AuthErrorCode = {
    InvalidCredentials: 'INVALID_CREDENTIALS',
    TokenInvalid: 'TOKEN_INVALID',
    TokenExpired: 'TOKEN_EXPIRED',
    RefreshRace: 'REFRESH_RACE',
    PasswordChangeRequired: 'PASSWORD_CHANGE_REQUIRED',
    WrongPassword: 'WRONG_PASSWORD',
    SamePassword: 'SAME_PASSWORD',
    WeakPassword: 'WEAK_PASSWORD',
    RateLimited: 'RATE_LIMITED',
    ForbiddenOrigin: 'FORBIDDEN_ORIGIN',
    InvalidClientType: 'INVALID_CLIENT_TYPE',
    Forbidden: 'FORBIDDEN',
    LastAdmin: 'LAST_ADMIN',
    EmailTaken: 'EMAIL_TAKEN',
    LoginTaken: 'LOGIN_TAKEN',
    DepartmentNameTaken: 'DEPARTMENT_NAME_TAKEN',
    DepartmentNotEmpty: 'DEPARTMENT_NOT_EMPTY',
    DepartmentHeadInactive: 'DEPARTMENT_HEAD_INACTIVE',
    EmployeeNotFound: 'EMPLOYEE_NOT_FOUND',
    DepartmentNotFound: 'DEPARTMENT_NOT_FOUND',
    DepartmentChoiceRequired: 'DEPARTMENT_CHOICE_REQUIRED',
    ProfileIncomplete: 'PROFILE_INCOMPLETE',
    PasswordResetRequestNotFound: 'PASSWORD_RESET_REQUEST_NOT_FOUND',
    PasswordResetRequestClosed: 'PASSWORD_RESET_REQUEST_CLOSED',
    EmployeeDismissed: 'EMPLOYEE_DISMISSED',
    OwnPasswordResetForbidden: 'OWN_PASSWORD_RESET_FORBIDDEN',
    AdminSelfRemovalForbidden: 'ADMIN_SELF_REMOVAL_FORBIDDEN',
    SeedPasswordsNotFound: 'SEED_PASSWORDS_NOT_FOUND',
    SeedPasswordsCorrupted: 'SEED_PASSWORDS_CORRUPTED',
    SeedPasswordsCleanupFailed: 'SEED_PASSWORDS_CLEANUP_FAILED',
    SeedInputInvalid: 'SEED_INPUT_INVALID',
    UserImportInvalid: 'USER_IMPORT_INVALID',
} as const;

export class InvalidCredentialsError extends BaseError {
    readonly code = AuthErrorCode.InvalidCredentials;

    constructor() {
        super('Invalid login or password');
    }
}

export class InvalidRefreshTokenError extends BaseError {
    readonly code = AuthErrorCode.TokenInvalid;

    constructor() {
        super('Invalid refresh token');
    }
}

export class RefreshRaceError extends BaseError {
    readonly code = AuthErrorCode.RefreshRace;

    constructor() {
        super('Refresh token was just rotated by a concurrent request');
    }
}

export class PasswordChangeRequiredError extends BaseError {
    readonly code = AuthErrorCode.PasswordChangeRequired;

    constructor() {
        super('Password change required');
    }
}

export class WrongPasswordError extends BaseError {
    readonly code = AuthErrorCode.WrongPassword;

    constructor() {
        super('Current password is wrong');
    }
}

export class SamePasswordError extends BaseError {
    readonly code = AuthErrorCode.SamePassword;

    constructor() {
        super('New password must differ from the current one');
    }
}

export class WeakPasswordError extends BaseError {
    readonly code = AuthErrorCode.WeakPassword;

    constructor(readonly violations: string[]) {
        super('Password does not satisfy the policy');
    }
}

export class AccessTokenExpiredError extends BaseError {
    readonly code = AuthErrorCode.TokenExpired;

    constructor() {
        super('Access token expired');
    }
}

export class AccessTokenInvalidError extends BaseError {
    readonly code = AuthErrorCode.TokenInvalid;

    constructor() {
        super('Invalid access token');
    }
}

export class RateLimitedError extends BaseError {
    readonly code = AuthErrorCode.RateLimited;

    constructor(readonly retryAfterSeconds: number) {
        super('Too many attempts, try again later');
    }
}

export class ForbiddenOriginError extends BaseError {
    readonly code = AuthErrorCode.ForbiddenOrigin;

    constructor() {
        super('Origin is not allowed');
    }
}

export class ForbiddenError extends BaseError {
    readonly code = AuthErrorCode.Forbidden;

    constructor() {
        super('Insufficient role');
    }
}

export class LastAdminError extends BaseError {
    readonly code = AuthErrorCode.LastAdmin;

    constructor() {
        super('The system must keep at least one active admin');
    }
}

export class EmailTakenError extends BaseError {
    readonly code = AuthErrorCode.EmailTaken;

    constructor() {
        super('Email is already used by another employee');
    }
}

export class LoginTakenError extends BaseError {
    readonly code = AuthErrorCode.LoginTaken;

    constructor() {
        super('Login is already taken');
    }
}

export class DepartmentNameTakenError extends BaseError {
    readonly code = AuthErrorCode.DepartmentNameTaken;

    constructor() {
        super('Department name is already taken');
    }
}

export class DepartmentNotEmptyError extends BaseError {
    readonly code = AuthErrorCode.DepartmentNotEmpty;

    constructor() {
        super('Department still has employees');
    }
}

export class DepartmentHeadInactiveError extends BaseError {
    readonly code = AuthErrorCode.DepartmentHeadInactive;

    constructor() {
        super('A dismissed employee cannot head a department');
    }
}

export class EmployeeNotFoundError extends BaseError {
    readonly code = AuthErrorCode.EmployeeNotFound;

    constructor() {
        super('Employee not found');
    }
}

export class DepartmentNotFoundError extends BaseError {
    readonly code = AuthErrorCode.DepartmentNotFound;

    constructor() {
        super('Department not found');
    }
}

export class DepartmentChoiceRequiredError extends BaseError {
    readonly code = AuthErrorCode.DepartmentChoiceRequired;

    constructor(readonly departmentNames: string[]) {
        super(`Several departments are available, pick one: ${departmentNames.join(', ')}`);
    }
}

export class ProfileIncompleteError extends BaseError {
    readonly code = AuthErrorCode.ProfileIncomplete;

    constructor() {
        super('The employee has no profile yet: last name and first name are required');
    }
}

export class PasswordResetRequestNotFoundError extends BaseError {
    readonly code = AuthErrorCode.PasswordResetRequestNotFound;

    constructor() {
        super('Password reset request not found');
    }
}

export class PasswordResetRequestClosedError extends BaseError {
    readonly code = AuthErrorCode.PasswordResetRequestClosed;

    constructor() {
        super('Password reset request is already closed');
    }
}

export class EmployeeDismissedError extends BaseError {
    readonly code = AuthErrorCode.EmployeeDismissed;

    constructor() {
        super('The employee is dismissed');
    }
}

export class OwnPasswordResetForbiddenError extends BaseError {
    readonly code = AuthErrorCode.OwnPasswordResetForbidden;

    constructor() {
        super('An administrator cannot reset their own password');
    }
}

/** Internal: the unique index on open requests fired; never reaches HTTP, so it has no AuthErrorCode. */
export class PasswordResetRequestAlreadyOpenError extends BaseError {
    readonly code = 'PASSWORD_RESET_REQUEST_ALREADY_OPEN';

    constructor() {
        super('An open password reset request already exists for the employee');
    }
}

/** An admin may not take the admin role away from himself, even while other admins exist. */
export class AdminSelfRemovalForbiddenError extends BaseError {
    readonly code = AuthErrorCode.AdminSelfRemovalForbidden;

    constructor() {
        super('An admin cannot remove the admin role from himself');
    }
}

export class SeedPasswordsNotFoundError extends BaseError {
    readonly code = AuthErrorCode.SeedPasswordsNotFound;

    constructor() {
        super('There are no seed passwords to claim');
    }
}

export class SeedPasswordsCorruptedError extends BaseError {
    readonly code = AuthErrorCode.SeedPasswordsCorrupted;

    constructor(cause?: Error, metadata?: { file: string }) {
        super('The seed passwords file is corrupted', cause, metadata);
    }
}

export class SeedPasswordsCleanupFailedError extends BaseError {
    readonly code = AuthErrorCode.SeedPasswordsCleanupFailed;

    constructor(cause?: Error, metadata?: { file: string }) {
        super('The seed passwords file could not be deleted after reading', cause, metadata);
    }
}

export class SeedInputInvalidError extends BaseError {
    readonly code = AuthErrorCode.SeedInputInvalid;

    constructor(metadata: { reason: string }) {
        super('The employee seed file cannot be loaded', undefined, metadata);
    }
}

export class UserImportInvalidError extends BaseError {
    readonly code = AuthErrorCode.UserImportInvalid;

    constructor(readonly problems: string[]) {
        super('The users snapshot cannot be imported');
    }
}

/** A transferred password hash is not an argon2id hash. */
export class InvalidPasswordHashError extends Error {}
