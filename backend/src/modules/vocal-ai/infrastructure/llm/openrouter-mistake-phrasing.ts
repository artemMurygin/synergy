import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';
import {
    MistakePhrasingNotConfiguredError,
    MistakePhrasingPort,
    type MistakePhrasingInput,
    type PhrasedMistakes,
} from '../../application/personal-report/mistake-phrasing.port';

const outputSchema = z.object({
    items: z.array(
        z.object({
            criterionId: z.string().describe('Идентификатор критерия из входа, без изменений'),
            text: z.string().describe('Короткая формулировка ошибки'),
        }),
    ),
});

type PhrasingOutput = z.infer<typeof outputSchema>;

export const PHRASING_SYSTEM_PROMPT = `Ты помогаешь руководителю отдела продаж: по пояснениям системы оценки звонков коротко формулируешь ошибки сотрудника.

На входе JSON: список критериев, где сотрудник потерял баллы. У каждого — criterionId, название, число звонков с ошибкой, число всех звонков и пояснения оценки.

Для каждого критерия верни одну короткую формулировку ошибки:
- в третьем лице, глагол в настоящем времени («не выясняет бюджет», «не предлагает следующий шаг»);
- без цифр, без имён и без советов;
- только на основе пояснений, ничего не придумывай;
- одна короткая фраза, без точки в конце;
- criterionId возвращай без изменений.
Пиши по-русски.`;

export interface OpenRouterMistakePhrasingOptions {
    /** false: формулировки выключены в конфиге. */
    readonly enabled: boolean;
    /** Есть ли ключ `OPENROUTER_API_KEY`. */
    readonly hasApiKey: boolean;
    readonly createModel: () => BaseChatModel;
    readonly timeoutMs: number;
}

/** ChatOpenAI против OpenRouter: модель из конфига, temperature 0, таймаут запроса. */
export function createMistakePhrasingModel(settings: {
    readonly apiKey: string;
    readonly baseURL: string;
    readonly modelName: string;
    readonly timeoutMs: number;
}): ChatOpenAI {
    return new ChatOpenAI({
        model: settings.modelName,
        apiKey: settings.apiKey,
        temperature: 0,
        timeout: settings.timeoutMs,
        // повторы делает очередь, не клиент
        maxRetries: 0,
        configuration: { baseURL: settings.baseURL },
    });
}

/** Структурированный вывод (zod); без ключа или при `enabled = false` падает MistakePhrasingNotConfiguredError. */
export class OpenRouterMistakePhrasing extends MistakePhrasingPort {
    private model: BaseChatModel | null = null;

    constructor(private readonly options: OpenRouterMistakePhrasingOptions) {
        super();
    }

    async phrase(input: MistakePhrasingInput): Promise<PhrasedMistakes> {
        if (!this.options.enabled) {
            throw new MistakePhrasingNotConfiguredError('llm.enabled = false');
        }
        if (!this.options.hasApiKey) {
            throw new MistakePhrasingNotConfiguredError('OPENROUTER_API_KEY is not set');
        }
        this.model ??= this.options.createModel();
        const structured = this.model.withStructuredOutput<PhrasingOutput>(outputSchema, {
            name: 'mistake_phrasing',
            method: 'functionCalling',
        });
        const messages = [
            new SystemMessage(PHRASING_SYSTEM_PROMPT),
            new HumanMessage(JSON.stringify(input.items)),
        ];
        let timer: NodeJS.Timeout | undefined;
        try {
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    reject(
                        new Error(
                            `Mistake phrasing timed out after ${String(this.options.timeoutMs)} ms`,
                        ),
                    );
                }, this.options.timeoutMs);
            });
            const raw = await Promise.race([structured.invoke(messages), timeout]);
            return outputSchema.parse(raw);
        } finally {
            clearTimeout(timer);
        }
    }
}
