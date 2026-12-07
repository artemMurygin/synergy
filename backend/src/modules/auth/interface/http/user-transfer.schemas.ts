import { type z } from 'zod';
import { UserImportInvalidError } from '../../domain/errors';
import { seedFileSchema } from '../../application/seed-users.cli';

/**
 * The transfer body is the export format: every user carries a password hash. A plain password,
 * a missing hash (a generated password nobody sees) and the legacy array are rejected.
 */
export const userImportBodySchema = seedFileSchema.superRefine((value, ctx) => {
    value.users.forEach((user, index) => {
        if (user.password !== undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['users', index, 'password'],
                message: 'A plain password is not accepted: pass passwordHash',
            });
        }
        if (user.passwordHash === undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['users', index, 'passwordHash'],
                message: 'Required: the transfer takes password hashes only',
            });
        }
    });
});

export type UserImportBody = z.infer<typeof userImportBodySchema>;

/** Validates the import body and reports every problem as 400 USER_IMPORT_INVALID. */
export class UserImportBodyPipe {
    transform(value: unknown): UserImportBody {
        const result = userImportBodySchema.safeParse(value);
        if (!result.success) {
            throw new UserImportInvalidError(
                result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
            );
        }
        return result.data;
    }
}
