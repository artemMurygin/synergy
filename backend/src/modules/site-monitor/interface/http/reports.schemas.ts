import { z } from 'zod';

/** `YYYY-MM-DD` или `latest`; календарную корректность проверяет use case. */
export const dateParamSchema = z.string().regex(/^(\d{4}-\d{2}-\d{2}|latest)$/, {
    message: 'date must be YYYY-MM-DD or "latest"',
});

const integer = (name: string): z.ZodPipe<z.ZodString, z.ZodTransform<number, string>> =>
    z
        .string()
        .regex(/^\d{1,9}$/, { message: `${name} must be an integer` })
        .transform(Number);

const boolString = z.enum(['true', 'false']).transform((value) => value === 'true');

/** `tags` повторяемый: `?tags=a&tags=b`; одно значение приходит строкой. */
const repeatable = z
    .union([z.string(), z.array(z.string())])
    .transform((value) => (Array.isArray(value) ? value : [value]));

export const listRunsQuerySchema = z.strictObject({
    limit: integer('limit').optional(),
    before: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'before must be YYYY-MM-DD' })
        .optional(),
});
export type ListRunsQuery = z.infer<typeof listRunsQuerySchema>;

export const listCardsQuerySchema = z.strictObject({
    tags: repeatable.optional(),
    substantive: boolString.optional(),
    section: z.string().optional(),
    q: z.string().optional(),
    page: integer('page').optional(),
    pageSize: integer('pageSize').optional(),
});
export type ListCardsQuery = z.infer<typeof listCardsQuerySchema>;

export const listAddedQuerySchema = z.strictObject({
    section: z.string().optional(),
    q: z.string().optional(),
});
export type ListAddedQuery = z.infer<typeof listAddedQuerySchema>;

export const listRemovedQuerySchema = z.strictObject({
    section: z.string().optional(),
    q: z.string().optional(),
    reason: z.string().optional(),
});
export type ListRemovedQuery = z.infer<typeof listRemovedQuerySchema>;
