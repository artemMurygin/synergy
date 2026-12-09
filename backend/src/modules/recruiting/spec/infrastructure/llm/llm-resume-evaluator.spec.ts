import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';
import { TransientStepError } from '../../../domain/errors';
import { type ResumeProjection } from '../../../domain/resume-projection';
import { ScreeningCriteria } from '../../../domain/screening-criteria';
import { LlmResumeEvaluator } from '../../../infrastructure/llm/llm-resume-evaluator';

const CRITERIA = ScreeningCriteria.create({ mustHave: ['Java'], dealBreakers: ['Релокация'] });

function projection(key: string): ResumeProjection {
    return {
        key,
        title: `Резюме ${key}`,
        age: null,
        area: null,
        salary: null,
        totalExperienceMonths: null,
        experience: [],
        education: { level: null, primary: [] },
        citizenship: [],
    };
}

interface Call {
    schema: unknown;
    options: unknown;
    messages: BaseMessage[];
}

function fakeModel(behaviour: () => Promise<unknown>, calls: Call[] = []): BaseChatModel {
    return {
        withStructuredOutput: (schema: unknown, options: unknown) => ({
            invoke: (messages: BaseMessage[]) => {
                calls.push({ schema, options, messages });
                return behaviour();
            },
        }),
    } as unknown as BaseChatModel;
}

function make(model: BaseChatModel): LlmResumeEvaluator {
    return new LlmResumeEvaluator({ createModel: () => model });
}

const item = (key: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    key,
    verdict: 'match',
    score: 8,
    summary: 'Подходит',
    unverifiable: [],
    ...extra,
});

describe('LlmResumeEvaluator', () => {
    it('returns verdicts by key from one structured call', async () => {
        const calls: Call[] = [];
        const evaluator = make(
            fakeModel(
                () =>
                    Promise.resolve({
                        results: [
                            item('r1'),
                            item('r2', {
                                verdict: 'reject',
                                score: 2,
                                summary: 'Нет Java',
                                unverifiable: ['английский'],
                            }),
                        ],
                    }),
                calls,
            ),
        );
        const result = await evaluator.evaluate(CRITERIA, [projection('r1'), projection('r2')]);
        expect(calls).toHaveLength(1);
        expect(calls[0].options).toMatchObject({ method: 'jsonSchema' });
        const human = JSON.stringify(calls[0].messages.at(-1)?.content);
        expect(human).toContain('\\"key\\":\\"r1\\"');
        expect(human).toContain('Java');
        expect(result.get('r1')?.decision).toBe('match');
        expect(result.get('r2')?.decision).toBe('reject');
        expect(result.get('r2')?.score).toBe(2);
        expect(result.get('r2')?.unverifiable).toEqual(['английский']);
    });

    it('returns an empty map without calling the model for an empty batch', async () => {
        const calls: Call[] = [];
        const result = await make(
            fakeModel(() => Promise.resolve({ results: [] }), calls),
        ).evaluate(CRITERIA, []);
        expect(result.size).toBe(0);
        expect(calls).toHaveLength(0);
    });

    it('throws TransientStepError when a key is missing from the answer', async () => {
        const evaluator = make(fakeModel(() => Promise.resolve({ results: [item('r1')] })));
        await expect(
            evaluator.evaluate(CRITERIA, [projection('r1'), projection('r2')]),
        ).rejects.toBeInstanceOf(TransientStepError);
    });

    it('throws TransientStepError for an answer that violates the schema', async () => {
        const evaluator = make(
            fakeModel(() => Promise.resolve({ results: [item('r1', { score: 42 })] })),
        );
        await expect(evaluator.evaluate(CRITERIA, [projection('r1')])).rejects.toBeInstanceOf(
            TransientStepError,
        );
    });

    it.each([429, 500, 503])('maps model status %i to TransientStepError', async (status) => {
        const evaluator = make(
            fakeModel(() => Promise.reject(Object.assign(new Error('x'), { status }))),
        );
        await expect(evaluator.evaluate(CRITERIA, [projection('r1')])).rejects.toBeInstanceOf(
            TransientStepError,
        );
    });

    it('maps network failures to TransientStepError', async () => {
        const evaluator = make(
            fakeModel(() =>
                Promise.reject(Object.assign(new Error('reset'), { code: 'ECONNRESET' })),
            ),
        );
        await expect(evaluator.evaluate(CRITERIA, [projection('r1')])).rejects.toBeInstanceOf(
            TransientStepError,
        );
    });

    it('does not leak resume data into the error', async () => {
        const evaluator = make(
            fakeModel(() =>
                Promise.reject(Object.assign(new Error('Резюме r1 секрет'), { status: 500 })),
            ),
        );
        const error = await evaluator
            .evaluate(CRITERIA, [projection('r1')])
            .catch((e: unknown) => e);
        expect((error as Error).message).not.toContain('секрет');
    });

    it('does not mask client errors (401) as transient', async () => {
        const evaluator = make(
            fakeModel(() => Promise.reject(Object.assign(new Error('auth'), { status: 401 }))),
        );
        const error = await evaluator
            .evaluate(CRITERIA, [projection('r1')])
            .catch((e: unknown) => e);
        expect(error).not.toBeInstanceOf(TransientStepError);
    });

    it('truncates an overlong summary to the limit instead of failing', async () => {
        const evaluator = make(
            fakeModel(() =>
                Promise.resolve({ results: [item('r1', { summary: 'я'.repeat(800) })] }),
            ),
        );
        const result = await evaluator.evaluate(CRITERIA, [projection('r1')]);
        expect(result.get('r1')?.summary.length).toBeLessThanOrEqual(500);
    });
});
