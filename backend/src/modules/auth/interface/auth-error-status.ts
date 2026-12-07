import { HttpStatus } from '@nestjs/common';
import { registerErrorStatuses } from '../../../shared/http/error-status.registry';
import { AccessErrorCode } from '../domain/access/errors';
import { AuthErrorCode } from '../domain/errors';

export function registerAuthErrorStatuses(): void {
    registerErrorStatuses({
        [AuthErrorCode.InvalidCredentials]: HttpStatus.UNAUTHORIZED,
        [AuthErrorCode.TokenInvalid]: HttpStatus.UNAUTHORIZED,
        [AuthErrorCode.TokenExpired]: HttpStatus.UNAUTHORIZED,
        [AuthErrorCode.RefreshRace]: HttpStatus.CONFLICT,
        [AuthErrorCode.PasswordChangeRequired]: HttpStatus.FORBIDDEN,
        [AuthErrorCode.WrongPassword]: HttpStatus.UNPROCESSABLE_ENTITY,
        [AuthErrorCode.SamePassword]: HttpStatus.UNPROCESSABLE_ENTITY,
        [AuthErrorCode.WeakPassword]: HttpStatus.UNPROCESSABLE_ENTITY,
        [AuthErrorCode.RateLimited]: HttpStatus.TOO_MANY_REQUESTS,
        [AuthErrorCode.ForbiddenOrigin]: HttpStatus.FORBIDDEN,
        [AuthErrorCode.Forbidden]: HttpStatus.FORBIDDEN,
        [AuthErrorCode.LastAdmin]: HttpStatus.CONFLICT,
        [AuthErrorCode.EmailTaken]: HttpStatus.CONFLICT,
        [AuthErrorCode.LoginTaken]: HttpStatus.CONFLICT,
        [AuthErrorCode.DepartmentNameTaken]: HttpStatus.CONFLICT,
        [AuthErrorCode.DepartmentNotEmpty]: HttpStatus.CONFLICT,
        [AuthErrorCode.DepartmentHeadInactive]: HttpStatus.CONFLICT,
        [AuthErrorCode.EmployeeNotFound]: HttpStatus.NOT_FOUND,
        [AuthErrorCode.DepartmentNotFound]: HttpStatus.NOT_FOUND,
        [AuthErrorCode.DepartmentChoiceRequired]: HttpStatus.BAD_REQUEST,
        [AuthErrorCode.ProfileIncomplete]: HttpStatus.BAD_REQUEST,
        [AuthErrorCode.PasswordResetRequestNotFound]: HttpStatus.NOT_FOUND,
        [AuthErrorCode.PasswordResetRequestClosed]: HttpStatus.CONFLICT,
        [AuthErrorCode.EmployeeDismissed]: HttpStatus.CONFLICT,
        [AuthErrorCode.OwnPasswordResetForbidden]: HttpStatus.CONFLICT,
        [AuthErrorCode.AdminSelfRemovalForbidden]: HttpStatus.CONFLICT,
        [AuthErrorCode.SeedPasswordsNotFound]: HttpStatus.NOT_FOUND,
        [AuthErrorCode.SeedPasswordsCorrupted]: HttpStatus.INTERNAL_SERVER_ERROR,
        [AuthErrorCode.SeedPasswordsCleanupFailed]: HttpStatus.INTERNAL_SERVER_ERROR,
        [AuthErrorCode.SeedInputInvalid]: HttpStatus.INTERNAL_SERVER_ERROR,
        [AuthErrorCode.UserImportInvalid]: HttpStatus.BAD_REQUEST,
        [AccessErrorCode.RoleNotFound]: HttpStatus.NOT_FOUND,
        [AccessErrorCode.RoleInUse]: HttpStatus.CONFLICT,
        [AccessErrorCode.RoleSystemProtected]: HttpStatus.CONFLICT,
        [AccessErrorCode.RoleNameTaken]: HttpStatus.CONFLICT,
        [AccessErrorCode.PermissionUnknown]: HttpStatus.BAD_REQUEST,
        [AccessErrorCode.PermissionScopeInvalid]: HttpStatus.BAD_REQUEST,
    });
}
