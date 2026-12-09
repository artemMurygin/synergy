import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { TransientStepError } from '../../domain/errors';
import { ResumeEvaluatorPort } from '../../domain/ports/resume-evaluator.port';
import { type ResumeProjection } from '../../domain/resume-projection';
import { ResumeVerdict, SUMMARY_MAX_LENGTH } from '../../domain/resume-verdict';
import { type ScreeningCriteria } from '../../domain/screening-criteria';
import {
    RESUME_EVALUATOR_SYSTEM_PROMPT,
    buildResumeEvaluatorHumanPrompt,
} from './resume-evaluator-prompt';

export const ResumeEvaluationSchema = z.object({
    results: z.array(
        z.object({
            key: z.string().min(1),
            verdict: z.enum(['match', 'reject']),
            score: z.number().int().min(0).max(10),
            summary: z.string(),
            unverifiable: z.array(z.string()),
        }),
    ),
});

export interface LlmResumeEvaluatorOptions {
    readonly createModel: () => BaseChatModel;
}

const TRANSIENT_CODES = new Set([
    'ECONNRESET',
    'ECONNREFUSED',
    'ETIMEDOUT',
    'ENOTFOUND',
    'EAI_AGAIN',
]);

/** Одна структурированная LLM-оценка пачки резюме. */
export class LlmResumeEvaluator extends ResumeEvaluatorPort {
    private model: BaseChatModel | null = null;

    constructor(private readonly options: LlmResumeEvaluatorOptions) {
        super();
    }

    async evaluate(
        criteria: ScreeningCriteria,
        projections: ResumeProjection[],
    ): Promise<Map<string, ResumeVerdict>> {
        const verdicts = new Map<string, ResumeVerdict>();
        if (projections.length === 0) return verdicts;

        let parsed: z.infer<typeof ResumeEvaluationSchema>;
        try {
            this.model ??= this.options.createModel();
            const structured = this.model.withStructuredOutput(ResumeEvaluationSchema, {
                name: 'resume_evaluation',
                // Claude 5.5 не принимает принудительный tool_choice: структура через JSON-схему.
                method: 'jsonSchema',
            });
            const raw: unknown = await structured.invoke([
                new SystemMessage(RESUME_EVALUATOR_SYSTEM_PROMPT),
                new HumanMessage(buildResumeEvaluatorHumanPrompt(criteria, projections)),
            ]);
            parsed = ResumeEvaluationSchema.parse(raw);
        } catch (error) {
            throw classify(error);
        }

        for (const entry of parsed.results) {
            verdicts.set(
                entry.key,
                ResumeVerdict.create({
                    decision: entry.verdict,
                    score: entry.score,
                    summary: entry.summary.slice(0, SUMMARY_MAX_LENGTH),
                    unverifiable: entry.unverifiable,
                }),
            );
        }
        for (const projection of projections) {
            if (!verdicts.has(projection.key)) {
                throw new TransientStepError('Модель не вернула оценку для части резюме');
            }
        }
        return verdicts;
    }
}

/** Причина не прикрепляется: ошибка LLM может содержать тело запроса с данными резюме. */
function classify(error: unknown): Error {
    if (error instanceof z.ZodError) {
        return new TransientStepError('Модель вернула ответ неверной структуры');
    }
    const candidate = error as { status?: unknown; code?: unknown; name?: unknown } | null;
    const status = typeof candidate?.status === 'number' ? candidate.status : null;
    if (status === 429 || (status !== null && status >= 500)) {
        return new TransientStepError(`Временный сбой модели (${String(status)})`);
    }
    if (typeof candidate?.code === 'string' && TRANSIENT_CODES.has(candidate.code)) {
        return new TransientStepError('Сетевой сбой при обращении к модели');
    }
    if (candidate?.name === 'TimeoutError' || candidate?.name === 'AbortError') {
        return new TransientStepError('Таймаут обращения к модели');
    }
    return error instanceof Error ? error : new Error('Неизвестная ошибка оценщика');
}
