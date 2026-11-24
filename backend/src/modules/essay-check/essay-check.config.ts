import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';

const BYTES_PER_MB = 1024 * 1024;

/** Essay-check settings read once from the environment (see ESSAY_CHECK_* in env.schema.ts). */
export interface EssayCheckSettings {
    readonly modelName: string;
    readonly llmTimeoutMs: number;
    readonly maxFileBytes: number;
    readonly rateLimit: number;
    readonly rateWindowMinutes: number;
    readonly retentionDays: number;
    readonly staleMinutes: number;
}

export function essayCheckSettingsFromConfig(config: ConfigService<Env, true>): EssayCheckSettings {
    return {
        modelName: config.get('ESSAY_CHECK_MODEL', { infer: true }),
        llmTimeoutMs: config.get('ESSAY_CHECK_LLM_TIMEOUT_SEC', { infer: true }) * 1000,
        maxFileBytes: config.get('ESSAY_CHECK_MAX_FILE_MB', { infer: true }) * BYTES_PER_MB,
        rateLimit: config.get('ESSAY_CHECK_RATE_LIMIT', { infer: true }),
        rateWindowMinutes: config.get('ESSAY_CHECK_RATE_WINDOW_MINUTES', { infer: true }),
        retentionDays: config.get('ESSAY_CHECK_RETENTION_DAYS', { infer: true }),
        staleMinutes: config.get('ESSAY_CHECK_STALE_MINUTES', { infer: true }),
    };
}
