import { z } from 'zod';

const verdict = z.enum(['Зачет', 'Незачет', 'Не проверялось']);

const evaluationItem = z.object({
    name: z.string(),
    description: z.string(),
    comment: z.string(),
    verdict,
});

export const essayCheckResultSchema = z.object({
    verdict: z.enum(['Зачет', 'Незачет']),
    wordCount: z.number().int().nonnegative(),
    summary: z.string(),
    requirements: z.array(evaluationItem),
    criteria: z.array(evaluationItem),
    recommendations: z.array(z.string()),
});

/** Response of GET /essay-checks/:id. Strips everything else, so the essay text cannot leak. */
export const essayCheckViewSchema = z.object({
    id: z.string(),
    status: z.enum(['queued', 'processing', 'done', 'failed']),
    topic: z.string(),
    createdAt: z.string(),
    completedAt: z.string().optional(),
    result: essayCheckResultSchema.optional(),
    reportUrl: z.string().optional(),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
});

export const essayCheckIdSchema = z.uuid();

export type EssayCheckViewResponse = z.infer<typeof essayCheckViewSchema>;
