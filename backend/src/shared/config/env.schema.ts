import { z } from 'zod';

const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;

// Заводские ключи MinIO из compose: допустимы только вне production.
const DEV_S3_CREDENTIAL = 'minioadmin';
const PRODUCTION_S3_CREDENTIALS = ['S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const;
// Секреты, обязательные в production (помимо ключей S3)
const PRODUCTION_REQUIRED = ['SITE_MONITOR_SHOT_URL_SECRET'] as const;

const bool = (fallback: 'true' | 'false'): z.ZodType<boolean, 'true' | 'false' | undefined> =>
    z
        .enum(['true', 'false'])
        .default(fallback)
        .transform((v) => v === 'true');

export const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().default(3000),
        POSTGRES_URL: z.string().min(1),

        REDIS_HOST: z.string().default('localhost'),
        REDIS_PORT: z.coerce.number().int().default(6379),
        REDIS_PASSWORD: z.string().optional(),
        REDIS_DB: z.coerce.number().int().default(0),

        OPENAI_API_KEY: z.string().optional(),
        OPENROUTER_API_KEY: z.string().optional(),
        OPENAI_BASE_URL: z.url().optional(),
        // Base URL of OpenRouter or of a reverse proxy in front of it
        OPENROUTER_BASE_URL: z.url().default('https://openrouter.ai/api/v1'),

        // Логин/пароль СИНЕРГИИ для двухшагового логина VocalAiGateway (SSO -> обмен на токен VocalAI)
        VOCAL_AI_SYNERGY_LOGIN: z.string().min(1).optional(),
        VOCAL_AI_SYNERGY_PASSWORD: z.string().min(1).optional(),
        VOCAL_AI_BASE_URL: z.url().default('https://app.vocal-ai.ru'),

        TELEGRAM_BOT_TOKEN: z.string().optional(),
        TELEGRAM_WEBHOOK_URL: z.url({ protocol: /^https$/ }).optional(),
        TELEGRAM_WEBHOOK_SECRET: z
            .string()
            .regex(TELEGRAM_WEBHOOK_SECRET_PATTERN, {
                message:
                    'TELEGRAM_WEBHOOK_SECRET must be 32-256 characters of A-Z, a-z, 0-9, _ or -',
            })
            .optional(),
        TELEGRAM_API_BASE_URL: z.url().default('https://api.telegram.org'),
        PORTAL_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),

        // Сервисный аккаунт Google для CLI-скриптов (catalog:load, programs:unified); серверу не нужен
        GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().min(1).optional(),
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().min(1).optional(),

        // Подбор резюме hh.ru (необязательно: без них модуль стартует, инструменты отвечают «не настроено»)
        HH_USER_AGENT: z.string().min(1).optional(),
        // Содержимое JSON-ключа сервисного аккаунта Google для записи в таблицы
        GOOGLE_SERVICE_ACCOUNT_JSON: z.string().min(1).optional(),

        LANGSMITH_TRACING: z
            .enum(['true', 'false'])
            .default('false')
            .transform((v) => v === 'true'),
        LANGSMITH_API_KEY: z.string().optional(),
        LANGSMITH_PROJECT: z.string().default('audit-agent'),
        LANGSMITH_ENDPOINT: z.url().optional(),

        JWT_SECRET: z.string().min(32),
        AUTH_ALLOWED_ORIGINS: z
            .string()
            .default('')
            .transform((v) =>
                v
                    .split(',')
                    .map((o) => o.trim())
                    .filter((o) => o !== ''),
            ),
        TRUST_PROXY: z.string().optional(),
        AUTH_SEED_FILE: z.string().optional(),
        AUTH_SEED_PASSWORDS_FILE: z
            .string()
            .optional()
            .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim())),
        AUTH_SEED_USERS: z
            .string()
            .optional()
            .transform((v, ctx) => {
                if (v === undefined) return undefined;
                try {
                    return JSON.parse(v) as unknown;
                } catch {
                    ctx.addIssue({ code: 'custom', message: 'AUTH_SEED_USERS must be valid JSON' });
                    return z.NEVER;
                }
            })
            .pipe(
                z
                    .array(
                        z.object({
                            login: z.string().min(1),
                            password: z.string().min(1).optional(),
                            roles: z.array(z.string()).optional(),
                        }),
                    )
                    .optional(),
            ),

        // S3-совместимое хранилище файлов (локально MinIO из compose)
        S3_ENDPOINT: z.url().default('http://localhost:9000'),
        S3_REGION: z.string().min(1).default('us-east-1'),
        S3_ACCESS_KEY: z.string().min(1).optional(),
        S3_SECRET_KEY: z.string().min(1).optional(),
        S3_BUCKET: z.string().min(1).default('files'),
        S3_FORCE_PATH_STYLE: bool('true'),

        // Секрет ссылок скачивания; без него выдача ссылок недоступна
        FILES_DOWNLOAD_TOKEN_SECRET: z.string().min(32).optional(),
        // Корень рабочих папок запусков; по умолчанию os.tmpdir() (решается в agent-files.config)
        // Монитор сайта: токен приёма (без него приём отвечает 503), секрет ссылок на снимки
        SITE_MONITOR_INGEST_TOKEN: z.string().min(32).optional(),
        SITE_MONITOR_SHOT_URL_SECRET: z.string().min(32).optional(),
        // MCP-доступ к каталогу на чтение: статичный Bearer-токен; без него POST /mcp отвечает 404
        CATALOG_MCP_TOKEN: z.string().min(32).optional(),
        VOCAL_AI_QUALITY_REPORT_CHAT_ID: z
            .string()
            .regex(/^-?\d+$/, 'Expected an integer Telegram chat id')
            .optional(),
        AGENT_WORKSPACE_ROOT: z.string().min(1).optional(),
        LOKI_URL: z.string().optional(),
    })
    .refine(
        (env) =>
            (env.GOOGLE_SERVICE_ACCOUNT_EMAIL === undefined) ===
            (env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY === undefined),
        {
            path: ['GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY'],
            message:
                'GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY must be set together',
        },
    )
    .refine((env) => !env.LANGSMITH_TRACING || env.LANGSMITH_API_KEY !== undefined, {
        path: ['LANGSMITH_API_KEY'],
        message: 'LANGSMITH_API_KEY is required when LANGSMITH_TRACING=true',
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV !== 'production') return;
        for (const name of [...PRODUCTION_S3_CREDENTIALS, ...PRODUCTION_REQUIRED]) {
            if (env[name] !== undefined) continue;
            ctx.addIssue({
                code: 'custom',
                path: [name],
                message: `${name} is required when NODE_ENV=production`,
            });
        }
    })
    .transform((env) => ({
        ...env,
        S3_ACCESS_KEY: env.S3_ACCESS_KEY ?? DEV_S3_CREDENTIAL,
        S3_SECRET_KEY: env.S3_SECRET_KEY ?? DEV_S3_CREDENTIAL,
    }));

export type Env = z.output<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
    // Пустые строки из .env считаем отсутствующими значениями
    const cleaned = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
    const parsed = envSchema.safeParse(cleaned);
    if (!parsed.success) {
        throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
    }
    return parsed.data;
}
