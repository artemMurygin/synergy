import { z } from 'zod';
import { RerankError } from '../../domain/errors';
import { RerankerPort, type RerankScore } from '../../domain/ports/reranker.port';

export interface RerankerOptions {
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly model: string;
    /** Максимум символов документа, уходящих в модель. */
    readonly documentChars: number;
    readonly fetchImpl: typeof fetch;
}

const responseSchema = z.object({
    results: z.array(
        z.object({ index: z.number().int().nonnegative(), relevance_score: z.number() }),
    ),
});

/** Реранкинг через OpenRouter POST /rerank; тайм-аут задаёт вызывающий через AbortSignal. */
export class Reranker extends RerankerPort {
    constructor(private readonly options: RerankerOptions) {
        super();
    }

    async rerank(
        query: string,
        documents: readonly string[],
        topN: number,
        signal: AbortSignal,
    ): Promise<RerankScore[]> {
        const { baseUrl, apiKey, model, documentChars, fetchImpl } = this.options;
        let response: Response;
        try {
            response = await fetchImpl(`${baseUrl}/rerank`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model,
                    query,
                    documents: documents.map((doc) => doc.slice(0, documentChars)),
                    top_n: topN,
                }),
                signal,
            });
        } catch (cause) {
            const name = cause instanceof Error ? cause.name : 'Error';
            const aborted = signal.aborted || name === 'AbortError' || name === 'TimeoutError';
            throw new RerankError(
                aborted ? 'Реранкинг прерван (AbortSignal)' : `Сетевая ошибка реранкинга (${name})`,
                null,
                aborted,
            );
        }
        if (!response.ok) {
            throw new RerankError(
                `OpenRouter rerank: HTTP ${String(response.status)}`,
                response.status,
                false,
            );
        }
        let body: unknown;
        try {
            body = await response.json();
        } catch {
            throw new RerankError('OpenRouter rerank: ответ не JSON', response.status, false);
        }
        const parsed = responseSchema.safeParse(body);
        if (!parsed.success) {
            throw new RerankError(
                'OpenRouter rerank: неожиданный формат ответа',
                response.status,
                false,
            );
        }
        return parsed.data.results
            .map((item) => ({ index: item.index, score: item.relevance_score }))
            .sort((a, b) => b.score - a.score);
    }
}
