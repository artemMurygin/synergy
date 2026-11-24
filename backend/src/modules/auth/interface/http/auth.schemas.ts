import { z } from 'zod';
import { MAX_LOGIN_LENGTH } from '../../domain/login';
import { PASSWORD_RESET_COMMENT_MAX_LENGTH } from '../../domain/password-reset-comment';

export const loginRequestSchema = z.object({
    login: z.string().min(1),
    password: z.string().min(1),
});

export const refreshTokenBodySchema = z
    .object({ refreshToken: z.string().min(1).optional() })
    .optional();

export const changePasswordRequestSchema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(1),
});

export const passwordResetRequestBodySchema = z.object({
    login: z.string().trim().min(1).max(MAX_LOGIN_LENGTH),
    comment: z
        .string()
        .refine((comment) => comment.trim().length <= PASSWORD_RESET_COMMENT_MAX_LENGTH, {
            message: `Comment is longer than ${String(PASSWORD_RESET_COMMENT_MAX_LENGTH)} characters after trimming`,
        })
        .optional(),
});

export const passwordResetAcceptedResponseSchema = z.object({ status: z.literal('accepted') });

export const tokensResponseSchema = z.object({
    accessToken: z.string(),
    expiresIn: z.number().int().describe('Access token lifetime in seconds'),
    mustChangePassword: z.boolean(),
    refreshToken: z
        .string()
        .optional()
        .describe('Only for X-Client-Type: desktop; cookie clients get mh_refresh instead'),
});

export const currentUserResponseSchema = z.object({
    id: z.string(),
    login: z.string(),
    mustChangePassword: z.boolean(),
    roles: z
        .array(z.enum(['developer', 'admin']))
        .describe('Roles from the access token; [] if none'),
    permissions: z
        .array(z.object({ permission: z.string(), scope: z.string().optional() }))
        .describe('Effective permissions now (not at token issue); scope absent if unscoped'),
    fullName: z.string().describe('The login for a user without a profile'),
    lastName: z.string().nullable(),
    firstName: z.string().nullable(),
    middleName: z.string().nullable(),
    position: z.string().nullable(),
    department: z.object({ id: z.string(), name: z.string() }).nullable(),
});

export type TokensResponse = z.infer<typeof tokensResponseSchema>;
