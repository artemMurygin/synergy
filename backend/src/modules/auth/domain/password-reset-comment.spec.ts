import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError, BaseError, INTERNAL_ERROR } from '../../../shared/errors';
import { PasswordResetComment, PASSWORD_RESET_COMMENT_MAX_LENGTH } from './password-reset-comment';
import {
    InvalidPasswordResetRequestStatusError,
    PASSWORD_RESET_REQUEST_STATUSES,
    PasswordResetRequestStatus,
} from './password-reset-request-status';

describe('PasswordResetComment', () => {
    it('limit is 500', () => {
        expect(PASSWORD_RESET_COMMENT_MAX_LENGTH).toBe(500);
    });

    it.each([undefined, '', '   \n\t '])('%j becomes null', (raw) => {
        expect(PasswordResetComment.fromOptional(raw)).toBeNull();
    });

    it('trims surrounding whitespace', () => {
        expect(PasswordResetComment.fromOptional('  забыл пароль  ')?.value).toBe('забыл пароль');
    });

    it('accepts exactly 500 characters', () => {
        const raw = 'a'.repeat(500);
        expect(PasswordResetComment.fromOptional(raw)?.value).toBe(raw);
    });

    it('rejects 501 characters', () => {
        expect(() => PasswordResetComment.fromOptional('a'.repeat(501))).toThrow(
            ArgumentInvalidError,
        );
    });

    it('measures the length after trim', () => {
        expect(PasswordResetComment.fromOptional(` ${'a'.repeat(500)} `)?.value).toHaveLength(500);
    });

    it('keeps markup as is', () => {
        expect(PasswordResetComment.fromOptional('<b>срочно</b>')?.value).toBe('<b>срочно</b>');
    });
});

describe('PasswordResetRequestStatus', () => {
    it('has the closed set of statuses', () => {
        expect(PASSWORD_RESET_REQUEST_STATUSES).toEqual([
            'open',
            'completed',
            'rejected',
            'cancelled',
        ]);
    });

    it.each(['open', 'completed', 'rejected', 'cancelled'])('parses %s', (raw) => {
        expect(PasswordResetRequestStatus.of(raw)).toBe(raw);
    });

    it('rejects an unknown value', () => {
        expect(() => PasswordResetRequestStatus.of('weird')).toThrow(
            InvalidPasswordResetRequestStatusError,
        );
        expect(() => PasswordResetRequestStatus.of(null)).toThrow(
            InvalidPasswordResetRequestStatusError,
        );
    });

    it('reports an unknown value as an internal BaseError', () => {
        const error = new InvalidPasswordResetRequestStatusError('Unknown status');
        expect(error).toBeInstanceOf(BaseError);
        expect(error.code).toBe(INTERNAL_ERROR);
    });
});
