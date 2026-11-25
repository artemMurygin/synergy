import { describe, expect, it } from 'vitest';
import {
    AuthErrorCode,
    EmployeeDismissedError,
    OwnPasswordResetForbiddenError,
    PasswordResetRequestAlreadyOpenError,
    PasswordResetRequestClosedError,
    PasswordResetRequestNotFoundError,
    DepartmentNameTakenError,
    DepartmentNotEmptyError,
    DepartmentHeadInactiveError,
    DepartmentNotFoundError,
    EmailTakenError,
    EmployeeNotFoundError,
    LastAdminError,
    LoginTakenError,
} from './errors';

describe('auth directory errors', () => {
    it.each([
        [new LastAdminError(), 'LAST_ADMIN'],
        [new EmailTakenError(), 'EMAIL_TAKEN'],
        [new LoginTakenError(), 'LOGIN_TAKEN'],
        [new DepartmentNameTakenError(), 'DEPARTMENT_NAME_TAKEN'],
        [new DepartmentNotEmptyError(), 'DEPARTMENT_NOT_EMPTY'],
        [new DepartmentHeadInactiveError(), 'DEPARTMENT_HEAD_INACTIVE'],
        [new EmployeeNotFoundError(), 'EMPLOYEE_NOT_FOUND'],
        [new DepartmentNotFoundError(), 'DEPARTMENT_NOT_FOUND'],
    ])('%s carries its code', (error, code) => {
        expect(error.code).toBe(code);
        expect(error).toBeInstanceOf(Error);
    });
});

describe('password reset errors', () => {
    it.each([
        [new PasswordResetRequestNotFoundError(), 'PASSWORD_RESET_REQUEST_NOT_FOUND'],
        [new PasswordResetRequestClosedError(), 'PASSWORD_RESET_REQUEST_CLOSED'],
        [new EmployeeDismissedError(), 'EMPLOYEE_DISMISSED'],
        [new OwnPasswordResetForbiddenError(), 'OWN_PASSWORD_RESET_FORBIDDEN'],
    ])('%s carries its code', (error, code) => {
        expect(error.code).toBe(code);
        expect(error).toBeInstanceOf(Error);
    });

    it('the internal already-open error is not in AuthErrorCode', () => {
        expect(new PasswordResetRequestAlreadyOpenError()).toBeInstanceOf(Error);
        expect(Object.values(AuthErrorCode)).not.toContain(
            new PasswordResetRequestAlreadyOpenError().code,
        );
    });
});
