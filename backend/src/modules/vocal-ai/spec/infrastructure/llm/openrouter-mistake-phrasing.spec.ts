import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';
import {
    MistakePhrasingNotConfiguredError,
    type MistakePhrasingInput,
} from '../../../application/personal-report/mistake-phrasing.port';
import {
    OpenRouterMistakePhrasing,
    PHRASING_SYSTEM_PROMPT,
} from '../../../infrastructure/llm/openrouter-mistake-phrasing';

interface Call {
    options: unknown;
    messages: BaseMessage[];
}

function fakeModel(answer: () => Promise<unknown>): { model: BaseChatModel; calls: Call[] } {
    const calls: Call[] = [];
    const model = {
        withStructuredOutput: (_schema: unknown, options: unknown) => ({
            invoke: (messages: BaseMessage[]) => {
                calls.push({ options, messages });
                return answer();
            },
        }),
    } as unknown as BaseChatModel;
    return { model, calls };
}

const INPUT: MistakePhrasingInput = {
    items: [
        {
            criterionId: '10',
            title: 'Выявление бюджета',
            count: 2,
            totalCalls: 5,
            reasons: ['Менеджер не уточнил бюджет клиента'],
        },
    ],
};

const make = (
    model: BaseChatModel,
    overrides: Partial<{ enabled: boolean; hasApiKey: boolean; timeoutMs: number }> = {},
): OpenRouterMistakePhrasing =>
    new OpenRouterMistakePhrasing({
        enabled: true,
        hasApiKey: true,
        timeoutMs: 1000,
        createModel: () => model,
        ...overrides,
    });

describe('OpenRouterMistakePhrasing', () => {
    it('отправляет промпт и анонимный вход, возвращает проверенный ответ', async () => {
        const { model, calls } = fakeModel(() =>
            Promise.resolve({ items: [{ criterionId: '10', text: 'не выясняет бюджет' }] }),
        );

        const result = await make(model).phrase(INPUT);

        expect(result).toEqual({ items: [{ criterionId: '10', text: 'не выясняет бюджет' }] });
        expect(calls[0].options).toMatchObject({ method: 'functionCalling' });
        const [system, human] = calls[0].messages;
        expect(system.content).toBe(PHRASING_SYSTEM_PROMPT);
        expect(JSON.parse(human.content as string)).toEqual(INPUT.items);
    });

    it('в сериализованном промпте нет ФИО и email (их нет и во входе)', async () => {
        const { model, calls } = fakeModel(() => Promise.resolve({ items: [] }));

        await make(model).phrase(INPUT);

        const serialized = calls[0].messages.map((m) => JSON.stringify(m.content)).join('\n');
        expect(serialized).not.toMatch(/@/);
        expect(serialized).not.toContain('Иванов');
        expect(Object.keys(INPUT.items[0]).sort()).toEqual(
            ['count', 'criterionId', 'reasons', 'title', 'totalCalls'].sort(),
        );
    });

    it('невалидный ответ модели — ошибка', async () => {
        const { model } = fakeModel(() => Promise.resolve({ items: [{ criterionId: 10 }] }));

        await expect(make(model).phrase(INPUT)).rejects.toThrow();
    });

    it('ошибка модели пробрасывается', async () => {
        const { model } = fakeModel(() => Promise.reject(new Error('boom')));

        await expect(make(model).phrase(INPUT)).rejects.toThrow('boom');
    });

    it('таймаут llm.timeoutMs — ошибка', async () => {
        const { model } = fakeModel(() => new Promise(() => undefined));

        await expect(make(model, { timeoutMs: 20 }).phrase(INPUT)).rejects.toThrow(/timed out/);
    });

    it('enabled = false: ошибка «не настроено», модель не создаётся', async () => {
        let created = false;
        const adapter = new OpenRouterMistakePhrasing({
            enabled: false,
            hasApiKey: true,
            timeoutMs: 1000,
            createModel: () => {
                created = true;
                throw new Error('must not be created');
            },
        });

        await expect(adapter.phrase(INPUT)).rejects.toBeInstanceOf(
            MistakePhrasingNotConfiguredError,
        );
        expect(created).toBe(false);
    });

    it('без OPENROUTER_API_KEY: ошибка «не настроено»', async () => {
        const { model } = fakeModel(() => Promise.resolve({ items: [] }));

        await expect(make(model, { hasApiKey: false }).phrase(INPUT)).rejects.toBeInstanceOf(
            MistakePhrasingNotConfiguredError,
        );
    });
});
