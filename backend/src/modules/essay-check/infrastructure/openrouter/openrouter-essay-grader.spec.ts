import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';
import { EssayGradingFailedError } from '../../domain/errors';
import type { RawGrading } from '../../domain/raw-grading';
import { ESSAY_GRADING_SYSTEM_PROMPT } from './essay-grading-prompt';
import { OpenRouterEssayGrader } from './openrouter-essay-grader';

const GRADING: RawGrading = {
    independence: { passed: true, comment: 'Самостоятельно' },
    k1: { passed: true, comment: 'Тема раскрыта' },
    k2: { passed: true, comment: 'Война и мир' },
    k3: { passed: true, comment: 'Логично' },
    k4: { passed: true, comment: 'Речь хорошая' },
    k5Errors: [{ fragment: 'жы', correction: 'жи', type: 'орфография' }],
    summary: 'Хорошая работа.',
    recommendations: ['Проверьте орфографию'],
};

interface Call {
    schema: unknown;
    options: unknown;
    messages: BaseMessage[];
}

function fakeModel(
    behaviour: (messages: BaseMessage[]) => Promise<unknown>,
    calls: Call[] = [],
): BaseChatModel {
    return {
        withStructuredOutput: (schema: unknown, options: unknown) => ({
            invoke: (messages: BaseMessage[]) => {
                calls.push({ schema, options, messages });
                return behaviour(messages);
            },
        }),
    } as unknown as BaseChatModel;
}

function make(
    model: BaseChatModel,
    timeoutMs = 1000,
): { grader: OpenRouterEssayGrader; logs: string[] } {
    const logs: string[] = [];
    const grader = new OpenRouterEssayGrader({
        createModel: () => model,
        modelName: 'test/model',
        timeoutMs,
        logger: { log: (m: string) => logs.push(m) },
    });
    return { grader, logs };
}

const INPUT = { topic: 'Что такое счастье?', text: 'Секретный текст сочинения про счастье.' };

describe('OpenRouterEssayGrader', () => {
    it('returns the parsed grading and sends the prompt with tagged data', async () => {
        const calls: Call[] = [];
        const { grader } = make(
            fakeModel(
                () =>
                    Promise.resolve({
                        parsed: GRADING,
                        raw: { usage_metadata: { input_tokens: 10, output_tokens: 5 } },
                    }),
                calls,
            ),
        );
        await expect(grader.grade(INPUT)).resolves.toEqual(GRADING);
        const [system, human] = calls[0].messages;
        expect(system.content).toBe(ESSAY_GRADING_SYSTEM_PROMPT);
        expect(human.content).toContain('<topic>\nЧто такое счастье?\n</topic>');
        expect(human.content).toContain('<essay>\nСекретный текст');
    });

    it('logs only model, tokens and duration', async () => {
        const { grader, logs } = make(
            fakeModel(() =>
                Promise.resolve({
                    parsed: GRADING,
                    raw: { usage_metadata: { input_tokens: 10, output_tokens: 5 } },
                }),
            ),
        );
        await grader.grade(INPUT);
        expect(logs).toHaveLength(1);
        expect(logs[0]).toContain('test/model');
        expect(logs[0]).toContain('10');
        expect(logs[0]).toContain('5');
        expect(logs[0]).toMatch(/\d+ ?ms/);
        expect(logs[0]).not.toContain('Секретный');
        expect(logs[0]).not.toContain('счастье');
    });

    it('fails with EssayGradingFailedError on an invalid answer', async () => {
        const { grader } = make(
            fakeModel(() => Promise.resolve({ parsed: { ...GRADING, recommendations: [] } })),
        );
        await expect(grader.grade(INPUT)).rejects.toBeInstanceOf(EssayGradingFailedError);
    });

    it('fails with EssayGradingFailedError on a missing answer', async () => {
        const { grader } = make(fakeModel(() => Promise.resolve({ parsed: null })));
        await expect(grader.grade(INPUT)).rejects.toBeInstanceOf(EssayGradingFailedError);
    });

    it('fails with EssayGradingFailedError on a network error without leaking the text', async () => {
        const { grader } = make(
            fakeModel(() => Promise.reject(new Error('ECONNRESET Секретный текст'))),
        );
        const error: unknown = await grader.grade(INPUT).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(EssayGradingFailedError);
        expect((error as Error).message).not.toContain('Секретный');
    });

    it('fails with EssayGradingFailedError on timeout', async () => {
        const { grader } = make(
            fakeModel(() => new Promise(() => undefined)),
            20,
        );
        await expect(grader.grade(INPUT)).rejects.toBeInstanceOf(EssayGradingFailedError);
    });
});
