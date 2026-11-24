import { z } from 'zod';

const MAX_WS_PING_INTERVAL_MS = 25_000;
const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
const TELEGRAM_BOT_USERNAME_PATTERN = /^@?[A-Za-z0-9_]{5,32}$/;

const ttl = (fallback: string): z.ZodDefault<z.ZodString> =>
    z
        .string()
        .regex(/^\d+[smhd]$/)
        .default(fallback);

const positiveInt = (fallback: number): z.ZodDefault<z.ZodCoercedNumber> =>
    z.coerce.number().int().positive().default(fallback);

// Заводские ключи MinIO из compose: допустимы только вне production.
const DEV_S3_CREDENTIAL = 'minioadmin';
const PRODUCTION_S3_CREDENTIALS = ['S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const;

const bool = (fallback: 'true' | 'false'): z.ZodType<boolean, 'true' | 'false' | undefined> =>
    z
        .enum(['true', 'false'])
        .default(fallback)
        .transform((v) => v === 'true');

export const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
        PORT: z.coerce.number().int().default(3000),
        LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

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
        // Модель эмбеддингов каталога программ (OpenRouter, vector(1536))
        CATALOG_EMBEDDING_MODEL: z.string().min(1).default('openai/text-embedding-3-small'),
        // Модель реранкинга поиска по каталогу (OpenRouter POST /rerank)
        CATALOG_RERANK_MODEL: z.string().min(1).default('cohere/rerank-v3.5'),
        OPENAI_MODEL: z.string().default('gpt-4o-mini'),
        OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
        OPENAI_MAX_RETRIES: z.coerce.number().int().nonnegative().default(1),
        // Speech-to-text model on OpenRouter, receives voice messages as input_audio
        TRANSCRIPTION_MODEL: z.string().min(1).default('google/gemini-3.1-flash-lite'),

        DEAL_SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(60),
        DEAL_SYNC_DEFAULT_WINDOW_MINUTES: z.coerce.number().int().positive().default(60),
        CRM_DRIVER: z.enum(['mock']).default('mock'),

        // Логин/пароль СИНЕРГИИ для двухшагового логина VocalAiGateway (SSO -> обмен на токен VocalAI)
        VOCAL_AI_SYNERGY_LOGIN: z.string().min(1).optional(),
        VOCAL_AI_SYNERGY_PASSWORD: z.string().min(1).optional(),
        VOCAL_AI_BASE_URL: z.url().default('https://app.vocal-ai.ru'),
        // ID проектов VocalAI для синхронизации звонков; пустой список -> планировщик не регистрирует ни одного job
        VOCAL_AI_PROJECT_IDS: z
            .string()
            .default('')
            .transform((v) =>
                v
                    .split(',')
                    .map((projectId) => projectId.trim())
                    .filter((projectId) => projectId !== ''),
            ),
        VOCAL_AI_SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(5),
        VOCAL_AI_SYNC_ATTEMPTS: z.coerce.number().int().positive().default(3),
        VOCAL_AI_SYNC_BACKOFF_MS: z.coerce.number().int().nonnegative().default(5000),
        // Дата (ISO), с которой начинается первичный backfill нового проекта; без неё backfill идёт с эпохи
        VOCAL_AI_BACKFILL_FROM_DATE: z.iso.date().optional(),
        // Очередь детализации звонков: лимит запросов к VocalAI в секунду, повторы и размер пачки sweep
        VOCAL_AI_DETAIL_RATE_PER_SECOND: z.coerce.number().int().positive().default(2),
        VOCAL_AI_DETAIL_ATTEMPTS: z.coerce.number().int().positive().default(5),
        VOCAL_AI_DETAIL_BACKOFF_MS: z.coerce.number().int().nonnegative().default(5000),
        VOCAL_AI_DETAIL_SWEEP_BATCH: z.coerce.number().int().positive().default(500),
        // Cron (Europe/Moscow) полной синхронизации справочников VocalAI
        VOCAL_AI_REFERENCE_SYNC_CRON: z.string().min(1).default('0 3 * * *'),
        // Тулы аналитики речи: statement_timeout запросов (мс) и бюджет размера ответа тула (символы)
        VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS: positiveInt(5000),
        VOCAL_AI_TOOL_RESPONSE_MAX_CHARS: positiveInt(12000),
        TELEGRAM_BOT_TOKEN: z.string().optional(),
        TELEGRAM_BOT_USERNAME: z.string().regex(TELEGRAM_BOT_USERNAME_PATTERN).optional(),
        TELEGRAM_UPDATES_MODE: z.enum(['webhook', 'polling', 'off']).default('off'),
        TELEGRAM_WEBHOOK_URL: z.url({ protocol: /^https$/ }).optional(),
        TELEGRAM_WEBHOOK_SECRET: z
            .string()
            .regex(TELEGRAM_WEBHOOK_SECRET_PATTERN, {
                message:
                    'TELEGRAM_WEBHOOK_SECRET must be 32-256 characters of A-Z, a-z, 0-9, _ or -',
            })
            .optional(),
        TELEGRAM_LINK_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(600),
        TELEGRAM_DELIVERY_RESERVATION_MS: z.coerce.number().int().positive().default(120000),
        TELEGRAM_API_BASE_URL: z.url().default('https://api.telegram.org'),
        PORTAL_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),

        DEAL_SYNC_ATTEMPTS: z.coerce.number().int().positive().default(3),
        DEAL_SYNC_BACKOFF_MS: z.coerce.number().int().nonnegative().default(5000),
        AUDIT_ATTEMPTS: z.coerce.number().int().positive().default(3),
        AUDIT_BACKOFF_MS: z.coerce.number().int().nonnegative().default(10000),
        NOTIFICATION_ATTEMPTS: z.coerce.number().int().positive().default(5),
        NOTIFICATION_BACKOFF_MS: z.coerce.number().int().nonnegative().default(5000),

        // Сервисный аккаунт Google для CLI-скриптов (catalog:load, programs:unified); серверу не нужен
        GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().min(1).optional(),
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().min(1).optional(),

        LANGSMITH_TRACING: z
            .enum(['true', 'false'])
            .default('false')
            .transform((v) => v === 'true'),
        LANGSMITH_API_KEY: z.string().optional(),
        LANGSMITH_PROJECT: z.string().default('audit-agent'),
        LANGSMITH_ENDPOINT: z.url().optional(),

        JWT_SECRET: z.string().min(32),
        AUTH_ACCESS_TTL: ttl('15m'),
        AUTH_REFRESH_TTL: ttl('14d'),
        AUTH_REFRESH_GRACE_SECONDS: z.coerce.number().int().nonnegative().default(10),
        AUTH_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
        AUTH_LOGIN_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),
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

        TASKS_MAX_FILE_SIZE_MB: z.coerce.number().int().positive().default(20),
        TASKS_MAX_FILES_PER_TASK: z.coerce.number().int().positive().default(10),

        // S3-совместимое хранилище файлов (локально MinIO из compose)
        S3_ENDPOINT: z.url().default('http://localhost:9000'),
        S3_REGION: z.string().min(1).default('us-east-1'),
        S3_ACCESS_KEY: z.string().min(1).optional(),
        S3_SECRET_KEY: z.string().min(1).optional(),
        S3_BUCKET: z.string().min(1).default('files'),
        S3_FORCE_PATH_STYLE: bool('true'),

        FILES_MAX_RECORDING_MB: positiveInt(1024),
        FILES_MAX_DOCUMENT_MB: positiveInt(50),
        FILES_MAX_IMAGE_MB: positiveInt(20),
        FILES_DOCUMENT_RETENTION_DAYS: positiveInt(30),
        FILES_RECORDING_RETENTION_DAYS: positiveInt(1),
        FILES_MAX_HOLD_DAYS: positiveInt(7),
        FILES_PURGE_CRON: z.string().min(1).default('0 3 * * *'),
        // Секрет ссылок скачивания; без него выдача ссылок недоступна
        FILES_DOWNLOAD_TOKEN_SECRET: z.string().min(32).optional(),
        FILES_DOWNLOAD_LINK_TTL_SEC: positiveInt(300),

        // Специалист по файлам: vision-модель (нет -> view_image не регистрируется), рабочая папка запуска
        VISION_MODEL: z.string().min(1).optional(),
        VISION_MAX_SIDE_PX: positiveInt(2000),
        // Корень рабочих папок запусков; по умолчанию os.tmpdir() (решается в agent-files.config)
        AGENT_WORKSPACE_ROOT: z.string().min(1).optional(),
        AGENT_WORKSPACE_MAX_MB: positiveInt(100),
        AGENT_WORKSPACE_MAX_FILES: positiveInt(20),

        // Расшифровка встреч целым файлом: OpenRouter STT (ключ OPENROUTER_API_KEY)
        MEETING_TRANSCRIPTION_MODEL: z.string().min(1).default('elevenlabs/scribe-v2'),
        // Таймаут одного HTTP-запроса на всю запись (240 с, не больше 290 с); не больше дедлайна job'а
        MEETING_TRANSCRIPTION_STT_TIMEOUT_MS: positiveInt(240_000).pipe(z.number().max(290_000)),
        // Предел сжатого файла, байты: в base64 (24 000 000) с JSON укладывается в 25 МБ OpenRouter
        MEETING_TRANSCRIPTION_MAX_AUDIO_BYTES: positiveInt(18_000_000),
        MEETING_TRANSCRIPTION_LANGUAGE: z.string().min(1).optional(),
        // Расшифровка голоса по HTTP: запросов на пользователя в минуту (окно 60 с)
        VOICE_TRANSCRIPTION_MAX_PER_MINUTE: positiveInt(20),

        // Проверка итогового сочинения (synergy.ru): модель OpenRouter, таймаут LLM, лимиты и сроки
        ESSAY_CHECK_MODEL: z.string().min(1).default('anthropic/claude-sonnet-4.5'),
        ESSAY_CHECK_LLM_TIMEOUT_SEC: positiveInt(90),
        ESSAY_CHECK_MAX_FILE_MB: positiveInt(10),
        // Запросов на IP в окне (фиксированное окно в Redis)
        ESSAY_CHECK_RATE_LIMIT: positiveInt(5),
        ESSAY_CHECK_RATE_WINDOW_MINUTES: positiveInt(60),
        ESSAY_CHECK_RETENTION_DAYS: positiveInt(3),
        // queued/processing старше срока отдаются как failed
        ESSAY_CHECK_STALE_MINUTES: positiveInt(10),
        ESSAY_CHECK_CONCURRENCY: positiveInt(4),
        // Ежедневная очистка (Europe/Moscow)
        ESSAY_CHECK_PURGE_CRON: z.string().min(1).default('30 3 * * *'),

        MEETING_TRANSCRIPTION_MAX_DURATION_SEC: positiveInt(4500),
        MEETING_TRANSCRIPTION_ATTEMPTS: positiveInt(3),
        MEETING_TRANSCRIPTION_CONCURRENCY: positiveInt(2),
        // Общий дедлайн одной попытки расшифровки; по истечении — failed с причиной timeout
        MEETING_TRANSCRIPTION_JOB_TIMEOUT_MS: positiveInt(7_200_000),

        // Модель извлечения задач из расшифровки; пусто — модель по умолчанию
        MEETING_TASKS_EXTRACTION_MODEL: z.string().min(1).optional(),
        // Порог длины расшифровки, после которого она режется на окна
        MEETING_TASKS_WINDOW_TOKENS: positiveInt(60_000),
        MEETING_TASKS_WINDOW_MINUTES: positiveInt(30),

        // Сообщение системы в чат: пауза перед повтором, пока идёт запуск, и предельный срок
        CHAT_SYSTEM_MESSAGE_RETRY_MS: positiveInt(5000),
        CHAT_SYSTEM_MESSAGE_DEADLINE_MS: positiveInt(600_000),

        // Блоки spec в ответах чата (виджеты, спайк): инструкция в промпте оркестратора
        CHAT_SPEC_WIDGETS: bool('false'),

        OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
        OUTBOX_BATCH_SIZE: z.coerce.number().int().positive().default(50),
        OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().positive().default(10),
        OUTBOX_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
        NOTIFICATIONS_WS_PING_INTERVAL_MS: z.coerce
            .number()
            .int()
            .positive()
            .max(MAX_WS_PING_INTERVAL_MS)
            .default(20000),

        LOKI_URL: z.string().optional(),
        LOKI_LABELS_APP: z.string().default('audit-agent'),
        METRICS_ENABLED: z
            .enum(['true', 'false'])
            .default('true')
            .transform((v) => v === 'true'),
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
    .refine(
        (env) =>
            env.MEETING_TRANSCRIPTION_STT_TIMEOUT_MS <= env.MEETING_TRANSCRIPTION_JOB_TIMEOUT_MS,
        {
            path: ['MEETING_TRANSCRIPTION_STT_TIMEOUT_MS'],
            message:
                'MEETING_TRANSCRIPTION_STT_TIMEOUT_MS must not exceed MEETING_TRANSCRIPTION_JOB_TIMEOUT_MS',
        },
    )
    .superRefine((env, ctx) => {
        if (env.TELEGRAM_UPDATES_MODE !== 'webhook') return;
        if (env.TELEGRAM_WEBHOOK_URL === undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['TELEGRAM_WEBHOOK_URL'],
                message: 'TELEGRAM_WEBHOOK_URL is required when TELEGRAM_UPDATES_MODE=webhook',
            });
        }
        if (env.TELEGRAM_WEBHOOK_SECRET === undefined) {
            ctx.addIssue({
                code: 'custom',
                path: ['TELEGRAM_WEBHOOK_SECRET'],
                message: 'TELEGRAM_WEBHOOK_SECRET is required when TELEGRAM_UPDATES_MODE=webhook',
            });
        }
    })
    .superRefine((env, ctx) => {
        if (env.NODE_ENV !== 'production') return;
        for (const name of PRODUCTION_S3_CREDENTIALS) {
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
