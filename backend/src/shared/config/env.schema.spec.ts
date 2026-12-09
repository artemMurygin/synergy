import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.schema';

const REQUIRED_ENV = {
    POSTGRES_URL: 'postgresql://audit:audit@localhost:5432/audit_agent',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
};

describe('validateEnv LangSmith settings', () => {
    it('disables tracing by default', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.LANGSMITH_TRACING).toBe(false);
        expect(env.LANGSMITH_PROJECT).toBe('audit-agent');
        expect(env.LANGSMITH_API_KEY).toBeUndefined();
    });

    it('treats empty values from .env as missing', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            LANGSMITH_TRACING: '',
            LANGSMITH_API_KEY: '',
            LANGSMITH_ENDPOINT: '',
        });

        expect(env.LANGSMITH_TRACING).toBe(false);
        expect(env.LANGSMITH_ENDPOINT).toBeUndefined();
    });

    it('requires an api key when tracing is enabled', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, LANGSMITH_TRACING: 'true' })).toThrow(
            'LANGSMITH_API_KEY is required when LANGSMITH_TRACING=true',
        );
    });

    it('accepts enabled tracing with an api key and a custom endpoint', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            LANGSMITH_TRACING: 'true',
            LANGSMITH_API_KEY: 'lsv2_test',
            LANGSMITH_ENDPOINT: 'https://eu.api.smith.langchain.com',
        });

        expect(env.LANGSMITH_TRACING).toBe(true);
        expect(env.LANGSMITH_ENDPOINT).toBe('https://eu.api.smith.langchain.com');
    });

    it('rejects an invalid endpoint', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, LANGSMITH_ENDPOINT: 'not-a-url' })).toThrow(
            'LANGSMITH_ENDPOINT',
        );
    });
});

describe('validateEnv OPENAI_BASE_URL and Google service account', () => {
    it('leaves both undefined by default', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.OPENAI_BASE_URL).toBeUndefined();
        expect(env.GOOGLE_SERVICE_ACCOUNT_EMAIL).toBeUndefined();
        expect(env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY).toBeUndefined();
    });

    it('accepts a base URL and service account credentials', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            OPENAI_BASE_URL: 'http://localhost:20128/v1',
            GOOGLE_SERVICE_ACCOUNT_EMAIL: 'bot@project.iam.gserviceaccount.com',
            GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:
                '-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----',
        });

        expect(env.OPENAI_BASE_URL).toBe('http://localhost:20128/v1');
        expect(env.GOOGLE_SERVICE_ACCOUNT_EMAIL).toBe('bot@project.iam.gserviceaccount.com');
    });

    it('rejects only one of the service account variables', () => {
        expect(() =>
            validateEnv({
                ...REQUIRED_ENV,
                GOOGLE_SERVICE_ACCOUNT_EMAIL: 'bot@project.iam.gserviceaccount.com',
            }),
        ).toThrow('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY');
    });

    it('rejects an invalid base URL', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, OPENAI_BASE_URL: 'not a url' })).toThrow();
    });
});

describe('validateEnv auth settings', () => {
    const { JWT_SECRET: _omit, ...WITHOUT_SECRET } = REQUIRED_ENV;

    it('requires JWT_SECRET', () => {
        expect(() => validateEnv(WITHOUT_SECRET)).toThrow('JWT_SECRET');
    });

    it('rejects a JWT_SECRET shorter than 32 characters', () => {
        expect(() => validateEnv({ ...WITHOUT_SECRET, JWT_SECRET: 'x'.repeat(31) })).toThrow(
            'JWT_SECRET',
        );
    });

    it('applies defaults', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.AUTH_ALLOWED_ORIGINS).toEqual([]);
        expect(env.AUTH_SEED_USERS).toBeUndefined();
        expect(env.AUTH_SEED_FILE).toBeUndefined();
        expect(env.TRUST_PROXY).toBeUndefined();
    });

    it('parses origins list and seed users, keeping optional roles and password', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            AUTH_ALLOWED_ORIGINS: 'chrome-extension://abcdef, http://localhost:5173',
            AUTH_SEED_USERS:
                '[{"login":"ivan"},{"login":"petr","password":"Temp12345678"},{"login":"dev","roles":["developer"]}]',
            AUTH_SEED_FILE: './db/seeds/users.json',
        });

        expect(env.AUTH_ALLOWED_ORIGINS).toEqual([
            'chrome-extension://abcdef',
            'http://localhost:5173',
        ]);
        expect(env.AUTH_SEED_USERS).toEqual([
            { login: 'ivan' },
            { login: 'petr', password: 'Temp12345678' },
            { login: 'dev', roles: ['developer'] },
        ]);
        expect(env.AUTH_SEED_FILE).toBe('./db/seeds/users.json');
    });

    it('rejects invalid seed JSON', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, AUTH_SEED_USERS: 'not json' })).toThrow(
            'AUTH_SEED_USERS',
        );
        expect(() =>
            validateEnv({ ...REQUIRED_ENV, AUTH_SEED_USERS: '[{"password":"x"}]' }),
        ).toThrow('AUTH_SEED_USERS');
    });
});

describe('validateEnv telegram settings', () => {
    const BOT_TOKEN = '123456:telegram-bot-token-secret-value';
    const WEBHOOK_SECRET = 's'.repeat(32);
    const WEBHOOK_ENV = {
        ...REQUIRED_ENV,
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_WEBHOOK_URL: 'https://api.example.com/telegram/webhook',
        TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
    };

    const errorText = (raw: Record<string, unknown>): string => {
        try {
            validateEnv(raw);
        } catch (error: unknown) {
            return error instanceof Error ? error.message : String(error);
        }
        throw new Error('validateEnv was expected to throw');
    };

    it('applies defaults', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
        expect(env.TELEGRAM_WEBHOOK_URL).toBeUndefined();
        expect(env.TELEGRAM_WEBHOOK_SECRET).toBeUndefined();
        expect(env.TELEGRAM_API_BASE_URL).toBe('https://api.telegram.org');
    });

    it('treats empty telegram values from .env as missing', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            TELEGRAM_BOT_TOKEN: '',
            TELEGRAM_WEBHOOK_URL: '',
            TELEGRAM_WEBHOOK_SECRET: '',
        });

        expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
        expect(env.TELEGRAM_WEBHOOK_URL).toBeUndefined();
    });

    it('accepts a full webhook configuration and a custom API address', () => {
        const env = validateEnv({ ...WEBHOOK_ENV, TELEGRAM_API_BASE_URL: 'http://127.0.0.1:8081' });

        expect(env.TELEGRAM_WEBHOOK_URL).toBe('https://api.example.com/telegram/webhook');
        expect(env.TELEGRAM_WEBHOOK_SECRET).toBe(WEBHOOK_SECRET);
        expect(env.TELEGRAM_API_BASE_URL).toBe('http://127.0.0.1:8081');
    });

    it('does not require webhook settings at startup (checked by the module config)', () => {
        expect(() =>
            validateEnv({
                ...REQUIRED_ENV,
                NODE_ENV: 'production',
                S3_ACCESS_KEY: 'a',
                S3_SECRET_KEY: 'b',
                SITE_MONITOR_SHOT_URL_SECRET: 's'.repeat(32),
            }),
        ).not.toThrow();
    });

    it('rejects a webhook secret shorter than 32 characters', () => {
        expect(() =>
            validateEnv({ ...WEBHOOK_ENV, TELEGRAM_WEBHOOK_SECRET: 's'.repeat(31) }),
        ).toThrow('TELEGRAM_WEBHOOK_SECRET');
    });

    it('rejects a webhook secret with characters Telegram does not allow', () => {
        expect(() =>
            validateEnv({ ...WEBHOOK_ENV, TELEGRAM_WEBHOOK_SECRET: `${'s'.repeat(32)}!` }),
        ).toThrow('TELEGRAM_WEBHOOK_SECRET');
    });

    it('rejects a webhook url that is not https', () => {
        expect(() =>
            validateEnv({ ...WEBHOOK_ENV, TELEGRAM_WEBHOOK_URL: 'http://api.example.com/hook' }),
        ).toThrow('TELEGRAM_WEBHOOK_URL');
    });

    it('rejects an invalid API address', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, TELEGRAM_API_BASE_URL: 'not a url' })).toThrow(
            'TELEGRAM_API_BASE_URL',
        );
    });

    it('does not put the bot token into validation errors', () => {
        const { TELEGRAM_WEBHOOK_SECRET: _omit, ...withoutSecret } = WEBHOOK_ENV;

        const invalidFields = errorText({ ...withoutSecret, TELEGRAM_WEBHOOK_URL: 'not a url' });

        expect(invalidFields).toContain('TELEGRAM_WEBHOOK_URL');
        expect(invalidFields).not.toContain(BOT_TOKEN);
    });
});

describe('validateEnv file storage settings', () => {
    it('uses local MinIO defaults for S3', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.S3_ENDPOINT).toBe('http://localhost:9000');
        expect(env.S3_REGION).toBe('us-east-1');
        expect(env.S3_ACCESS_KEY).toBe('minioadmin');
        expect(env.S3_SECRET_KEY).toBe('minioadmin');
        expect(env.S3_BUCKET).toBe('files');
        expect(env.S3_FORCE_PATH_STYLE).toBe(true);
        expect(env.FILES_DOWNLOAD_TOKEN_SECRET).toBeUndefined();
        expect(env.AGENT_WORKSPACE_ROOT).toBeUndefined();
    });

    it.each(['S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const)(
        'requires %s in production instead of the MinIO default',
        (name) => {
            const production = {
                ...REQUIRED_ENV,
                NODE_ENV: 'production',
                S3_ACCESS_KEY: 'prod-access-key',
                S3_SECRET_KEY: 'prod-secret-key',
                SITE_MONITOR_SHOT_URL_SECRET: 's'.repeat(32),
            };

            expect(() => validateEnv({ ...production, [name]: '' })).toThrow(
                `${name} is required when NODE_ENV=production`,
            );
            expect(validateEnv(production)[name]).toBe(production[name]);
        },
    );

    it('parses S3_FORCE_PATH_STYLE=false', () => {
        expect(
            validateEnv({ ...REQUIRED_ENV, S3_FORCE_PATH_STYLE: 'false' }).S3_FORCE_PATH_STYLE,
        ).toBe(false);
    });

    it('accepts a download token secret of 32+ characters', () => {
        const secret = 'x'.repeat(32);

        expect(
            validateEnv({ ...REQUIRED_ENV, FILES_DOWNLOAD_TOKEN_SECRET: secret })
                .FILES_DOWNLOAD_TOKEN_SECRET,
        ).toBe(secret);
    });

    it('rejects a download token secret shorter than 32 characters', () => {
        expect(() =>
            validateEnv({ ...REQUIRED_ENV, FILES_DOWNLOAD_TOKEN_SECRET: 'x'.repeat(31) }),
        ).toThrow('FILES_DOWNLOAD_TOKEN_SECRET');
    });

    it.each([
        ['S3_ENDPOINT', 'not a url'],
        ['S3_FORCE_PATH_STYLE', 'yes'],
    ])('rejects %s=%s', (name, value) => {
        expect(() => validateEnv({ ...REQUIRED_ENV, [name]: value })).toThrow(name);
    });
});

describe('validateEnv env contents', () => {
    const MOVED = {
        LOG_LEVEL: 'debug',
        CRM_DRIVER: 'mock',
        METRICS_ENABLED: 'false',
        OPENAI_MODEL: 'x',
        OPENAI_TIMEOUT_MS: '1',
        TRANSCRIPTION_MODEL: 'x',
        CATALOG_EMBEDDING_MODEL: 'x',
        CATALOG_RERANK_MODEL: 'x',
        TELEGRAM_UPDATES_MODE: 'webhook',
        TELEGRAM_BOT_USERNAME: 'bad name',
        TELEGRAM_LINK_TOKEN_TTL_SECONDS: '0',
        VOCAL_AI_PROJECT_IDS: '1,2',
        VOCAL_AI_DETAIL_RATE_PER_SECOND: '0',
        AUTH_ACCESS_TTL: 'soon',
        AUTH_LOGIN_MAX_ATTEMPTS: '0',
        TASKS_MAX_FILE_SIZE_MB: '0',
        FILES_MAX_RECORDING_MB: '0',
        FILES_DOWNLOAD_LINK_TTL_SEC: '-1',
        VISION_MODEL: 'x',
        AGENT_WORKSPACE_MAX_MB: '0',
        MEETING_TRANSCRIPTION_STT_TIMEOUT_MS: '9999999',
        MEETING_TRANSCRIPTION_JOB_TIMEOUT_MS: '1',
        ESSAY_CHECK_RATE_LIMIT: '0',
        CHAT_SPEC_WIDGETS: 'maybe',
        OUTBOX_BATCH_SIZE: '0',
        NOTIFICATIONS_WS_PING_INTERVAL_MS: '60000',
        LOKI_LABELS_APP: 'x',
    };

    it('does not fail on moved variables set in the environment', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, ...MOVED })).not.toThrow();
    });

    it('does not expose moved variables in the parsed env', () => {
        const env = validateEnv({ ...REQUIRED_ENV, ...MOVED });

        for (const name of Object.keys(MOVED)) {
            expect(env).not.toHaveProperty(name);
        }
    });

    it('contains only secrets, URLs and deployment parameters', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(Object.keys(env).sort()).toEqual(
            [
                'NODE_ENV',
                'PORT',
                'POSTGRES_URL',
                'REDIS_HOST',
                'REDIS_PORT',
                'REDIS_DB',
                'OPENROUTER_BASE_URL',
                'VOCAL_AI_BASE_URL',
                'TELEGRAM_API_BASE_URL',
                'LANGSMITH_TRACING',
                'LANGSMITH_PROJECT',
                'JWT_SECRET',
                'AUTH_ALLOWED_ORIGINS',
                'S3_ENDPOINT',
                'S3_REGION',
                'S3_ACCESS_KEY',
                'S3_SECRET_KEY',
                'S3_BUCKET',
                'S3_FORCE_PATH_STYLE',
            ].sort(),
        );
    });
});

describe('validateEnv site monitor settings', () => {
    const SECRET = 'a'.repeat(32);

    it('treats all site monitor variables as optional outside production', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.SITE_MONITOR_INGEST_TOKEN).toBeUndefined();
        expect(env.SITE_MONITOR_SHOT_URL_SECRET).toBeUndefined();
    });

    it('rejects an ingest token shorter than 32 characters', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, SITE_MONITOR_INGEST_TOKEN: 'short' })).toThrow(
            'SITE_MONITOR_INGEST_TOKEN',
        );
    });

    it('rejects a shot url secret shorter than 32 characters', () => {
        expect(() =>
            validateEnv({ ...REQUIRED_ENV, SITE_MONITOR_SHOT_URL_SECRET: 'short' }),
        ).toThrow('SITE_MONITOR_SHOT_URL_SECRET');
    });

    it('requires the shot url secret in production', () => {
        expect(() =>
            validateEnv({
                ...REQUIRED_ENV,
                NODE_ENV: 'production',
                S3_ACCESS_KEY: 'k',
                S3_SECRET_KEY: 'k',
            }),
        ).toThrow('SITE_MONITOR_SHOT_URL_SECRET is required when NODE_ENV=production');
    });

    it('accepts the full production set', () => {
        const env = validateEnv({
            ...REQUIRED_ENV,
            NODE_ENV: 'production',
            S3_ACCESS_KEY: 'k',
            S3_SECRET_KEY: 'k',
            SITE_MONITOR_INGEST_TOKEN: SECRET,
            SITE_MONITOR_SHOT_URL_SECRET: SECRET,
        });

        expect(env.SITE_MONITOR_INGEST_TOKEN).toBe(SECRET);
    });

    it('treats CATALOG_MCP_TOKEN as optional, empty string as absent', () => {
        expect(validateEnv(REQUIRED_ENV).CATALOG_MCP_TOKEN).toBeUndefined();
        expect(
            validateEnv({ ...REQUIRED_ENV, CATALOG_MCP_TOKEN: '' }).CATALOG_MCP_TOKEN,
        ).toBeUndefined();
    });

    it('rejects a CATALOG_MCP_TOKEN shorter than 32 characters', () => {
        expect(() => validateEnv({ ...REQUIRED_ENV, CATALOG_MCP_TOKEN: 'short' })).toThrow(
            'CATALOG_MCP_TOKEN',
        );
    });

    it('accepts a CATALOG_MCP_TOKEN of 32 characters', () => {
        const token = 'c'.repeat(32);
        expect(validateEnv({ ...REQUIRED_ENV, CATALOG_MCP_TOKEN: token }).CATALOG_MCP_TOKEN).toBe(
            token,
        );
    });

    it('treats VOCAL_AI_QUALITY_REPORT_CHAT_ID as optional, empty string as absent', () => {
        expect(validateEnv(REQUIRED_ENV).VOCAL_AI_QUALITY_REPORT_CHAT_ID).toBeUndefined();
        expect(
            validateEnv({ ...REQUIRED_ENV, VOCAL_AI_QUALITY_REPORT_CHAT_ID: '' })
                .VOCAL_AI_QUALITY_REPORT_CHAT_ID,
        ).toBeUndefined();
    });

    it('accepts an integer VOCAL_AI_QUALITY_REPORT_CHAT_ID and rejects anything else', () => {
        expect(
            validateEnv({ ...REQUIRED_ENV, VOCAL_AI_QUALITY_REPORT_CHAT_ID: '-1003289675141' })
                .VOCAL_AI_QUALITY_REPORT_CHAT_ID,
        ).toBe('-1003289675141');
        expect(() =>
            validateEnv({ ...REQUIRED_ENV, VOCAL_AI_QUALITY_REPORT_CHAT_ID: '@channel' }),
        ).toThrow('VOCAL_AI_QUALITY_REPORT_CHAT_ID');
    });
});

describe('validateEnv recruiting settings', () => {
    it('leaves HH_USER_AGENT and GOOGLE_SERVICE_ACCOUNT_JSON optional', () => {
        const env = validateEnv(REQUIRED_ENV);

        expect(env.HH_USER_AGENT).toBeUndefined();
        expect(env.GOOGLE_SERVICE_ACCOUNT_JSON).toBeUndefined();
    });

    it('accepts both values and treats empty ones as missing', () => {
        const set = validateEnv({
            ...REQUIRED_ENV,
            HH_USER_AGENT: 'Synergy/1.0 (hr@example.com)',
            GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"a@b"}',
        });
        expect(set.HH_USER_AGENT).toBe('Synergy/1.0 (hr@example.com)');
        expect(set.GOOGLE_SERVICE_ACCOUNT_JSON).toBe('{"client_email":"a@b"}');

        const empty = validateEnv({
            ...REQUIRED_ENV,
            HH_USER_AGENT: '',
            GOOGLE_SERVICE_ACCOUNT_JSON: '',
        });
        expect(empty.HH_USER_AGENT).toBeUndefined();
        expect(empty.GOOGLE_SERVICE_ACCOUNT_JSON).toBeUndefined();
    });
});
