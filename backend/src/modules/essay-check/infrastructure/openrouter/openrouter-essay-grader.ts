import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { Logger } from '@nestjs/common';
import { EssayGradingFailedError } from '../../domain/errors';
import type { EssayGrader } from '../../domain/ports/essay-grader.port';
import { RawGradingSchema, type RawGrading } from '../../domain/raw-grading';
import { ESSAY_GRADING_SYSTEM_PROMPT, buildEssayGradingHumanPrompt } from './essay-grading-prompt';

export interface EssayGraderLogger {
    log(message: string): void;
}

export interface OpenRouterEssayGraderOptions {
    readonly createModel: () => BaseChatModel;
    readonly modelName: string;
    readonly timeoutMs: number;
    readonly logger?: EssayGraderLogger;
}

/** ChatOpenAI against OpenRouter: the model name, temperature 0 and the request timeout. */
export function createEssayGradingModel(settings: {
    readonly apiKey: string | undefined;
    readonly baseURL: string;
    readonly modelName: string;
    readonly timeoutMs: number;
}): ChatOpenAI {
    if (settings.apiKey === undefined) {
        throw new Error(`OPENROUTER_API_KEY is required for model ${settings.modelName}`);
    }
    return new ChatOpenAI({
        model: settings.modelName,
        apiKey: settings.apiKey,
        temperature: 0,
        timeout: settings.timeoutMs,
        // retries are done by the queue job, not inside the client
        maxRetries: 0,
        configuration: { baseURL: settings.baseURL },
    });
}

interface StructuredResult {
    parsed?: unknown;
    raw?: { usage_metadata?: { input_tokens?: number; output_tokens?: number } };
}

/** Single structured LLM call. Any failure (network, timeout, invalid answer) is EssayGradingFailedError. */
export class OpenRouterEssayGrader implements EssayGrader {
    private model: BaseChatModel | null = null;
    private readonly logger: EssayGraderLogger;

    constructor(private readonly options: OpenRouterEssayGraderOptions) {
        this.logger = options.logger ?? new Logger(OpenRouterEssayGrader.name);
    }

    async grade(input: { topic: string; text: string }): Promise<RawGrading> {
        const started = Date.now();
        let timer: NodeJS.Timeout | undefined;
        try {
            this.model ??= this.options.createModel();
            const structured = this.model.withStructuredOutput(RawGradingSchema, {
                name: 'essay_grading',
                method: 'functionCalling',
                includeRaw: true,
            });
            const call = structured.invoke(
                [
                    new SystemMessage(ESSAY_GRADING_SYSTEM_PROMPT),
                    new HumanMessage(buildEssayGradingHumanPrompt(input)),
                ],
                { signal: AbortSignal.timeout(this.options.timeoutMs) },
            ) as Promise<StructuredResult>;
            const timeout = new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error('timeout'));
                }, this.options.timeoutMs);
            });
            const result = await Promise.race([call, timeout]);
            const grading = RawGradingSchema.parse(result.parsed);
            const usage = result.raw?.usage_metadata;
            this.logger.log(
                `essay grading: model=${this.options.modelName} inputTokens=${String(usage?.input_tokens ?? 'n/a')} outputTokens=${String(usage?.output_tokens ?? 'n/a')} duration=${String(Date.now() - started)}ms`,
            );
            return grading;
        } catch (error) {
            // the cause is not attached: LLM errors may echo the request body (the essay text)
            const kind = error instanceof Error ? error.name : 'unknown';
            throw new EssayGradingFailedError(`Essay grading failed (${kind})`);
        } finally {
            if (timer !== undefined) clearTimeout(timer);
        }
    }
}
