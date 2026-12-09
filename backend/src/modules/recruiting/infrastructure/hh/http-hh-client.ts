import { z } from 'zod';
import {
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    HhTemporaryError,
    RecruitingNotConfiguredError,
} from '../../domain/errors';

export interface HhClientLogger {
    warn(fields: Record<string, unknown>, message: string): void;
}

export interface HttpHhClientOptions {
    baseUrl: string;
    userAgent: string;
    getAccessToken: () => string | null;
    fetch?: typeof fetch;
    maxRetries?: number;
    retryDelayMs?: number;
    logger?: HhClientLogger;
}

const hhErrorBodySchema = z.object({
    description: z.string().nullish(),
    errors: z
        .array(z.object({ type: z.string().nullish(), value: z.string().nullish() }))
        .nullish(),
});

type HhErrorBody = z.infer<typeof hhErrorBodySchema>;

const DAILY_LIMIT_PREFIX = 'daily_resume_search_limit_';

export class HttpHhClient {
    private readonly fetchImpl: typeof fetch;
    private readonly maxRetries: number;
    private readonly retryDelayMs: number;

    constructor(private readonly options: HttpHhClientOptions) {
        this.fetchImpl = options.fetch ?? fetch;
        this.maxRetries = options.maxRetries ?? 3;
        this.retryDelayMs = options.retryDelayMs ?? 1000;
    }

    async get(path: string, query: URLSearchParams): Promise<unknown> {
        const token = this.options.getAccessToken();
        if (token === null || token === '' || this.options.userAgent === '') {
            throw new RecruitingNotConfiguredError();
        }
        const queryString = query.toString();
        const url = `${this.options.baseUrl}${path}${queryString === '' ? '' : `?${queryString}`}`;
        const init: RequestInit = {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                'HH-User-Agent': this.options.userAgent,
                Accept: 'application/json',
            },
        };

        for (let attempt = 0; ; attempt++) {
            let response: Response | undefined;
            let failure = '';
            try {
                response = await this.fetchImpl(url, init);
            } catch (error) {
                failure = `сетевая ошибка: ${errorName(error)}`;
            }
            if (response !== undefined) {
                if (response.status < 500) return this.handle(response);
                failure = `ответ ${String(response.status)}`;
            }
            if (attempt >= this.maxRetries) {
                throw new HhTemporaryError(`hh временно недоступен (${failure})`);
            }
            this.options.logger?.warn(
                { path, failure, attempt: attempt + 1, maxRetries: this.maxRetries },
                'hh request retry',
            );
            await sleep(this.retryDelayMs);
        }
    }

    private async handle(response: Response): Promise<unknown> {
        if (response.ok) return response.json();
        const body = await readBody(response);
        const errors = body.errors ?? [];
        const values = errors.map((entry) => entry.value ?? '');
        const status = response.status;

        if (status === 429 && values.some((value) => value.startsWith(DAILY_LIMIT_PREFIX))) {
            throw new HhDailyLimitError('Исчерпан дневной лимит поиска резюме hh');
        }
        if (status === 401 || status === 403) {
            throw new HhAuthorizationLostError(
                `Авторизация hh недействительна${values[0] ? ` (${values[0]})` : ''}`,
            );
        }
        if (status === 400) {
            const details = [body.description, ...errors.map(describeError)]
                .filter((part): part is string => typeof part === 'string' && part !== '')
                .join('; ');
            throw new HhInvalidParamsError(`hh отклонил параметры поиска: ${details}`);
        }
        throw new HhTemporaryError(`Неожиданный ответ hh: ${String(status)}`);
    }
}

function describeError(entry: { type?: string | null; value?: string | null }): string {
    return [entry.type, entry.value].filter(Boolean).join(': ');
}

async function readBody(response: Response): Promise<HhErrorBody> {
    try {
        const parsed = hhErrorBodySchema.safeParse(await response.json());
        return parsed.success ? parsed.data : {};
    } catch {
        return {};
    }
}

function errorName(error: unknown): string {
    return error instanceof Error ? error.name : 'unknown';
}

function sleep(ms: number): Promise<void> {
    return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));
}
