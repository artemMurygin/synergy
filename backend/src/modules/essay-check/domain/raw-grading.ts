import { z } from 'zod';

const judgement = z.object({ passed: z.boolean(), comment: z.string().min(1) });

export const GRAMMAR_ERROR_TYPES = ['орфография', 'пунктуация', 'грамматика'] as const;

/** Structured LLM answer: judgements only; verdicts for volume, K5 and the total are computed by code. */
export const RawGradingSchema = z.object({
    independence: judgement,
    k1: judgement,
    k2: judgement,
    k3: judgement,
    k4: judgement,
    k5Errors: z.array(
        z.object({
            fragment: z.string().min(1),
            correction: z.string(),
            type: z.enum(GRAMMAR_ERROR_TYPES),
        }),
    ),
    summary: z.string().min(1),
    recommendations: z.array(z.string().min(1)).min(1).max(5),
});

export type RawGrading = z.infer<typeof RawGradingSchema>;
