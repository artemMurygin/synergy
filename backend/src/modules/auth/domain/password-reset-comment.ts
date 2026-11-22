import { ArgumentInvalidError } from '../../../shared/errors';

export const PASSWORD_RESET_COMMENT_MAX_LENGTH = 500;

/** Comment of a password reset request: trimmed, up to 500 characters, markup is stored as is. */
export class PasswordResetComment {
    private constructor(readonly value: string) {}

    /** `undefined`, an empty string and whitespace only mean "no comment". */
    static fromOptional(raw: string | undefined): PasswordResetComment | null {
        const value = raw?.trim() ?? '';
        if (value.length === 0) return null;
        if (value.length > PASSWORD_RESET_COMMENT_MAX_LENGTH) {
            throw new ArgumentInvalidError(
                `Comment is longer than ${String(PASSWORD_RESET_COMMENT_MAX_LENGTH)} characters`,
            );
        }
        return new PasswordResetComment(value);
    }
}
