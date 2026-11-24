import { defineModuleConfig } from '../../shared/config/define-module-config';

const BYTES_PER_MB = 1024 * 1024;

/** Настройки модуля essay-check. Секреты и URL (`OPENROUTER_*`, Redis) остаются в env. Профильных различий нет. */
export const ESSAY_CHECK_CONFIG = defineModuleConfig({
    base: {
        /** Модель проверки сочинения (OpenRouter). */
        model: 'anthropic/claude-sonnet-4.5',
        /** Таймаут одного вызова LLM, с. */
        llmTimeoutSec: 90,
        /** Максимальный размер файла сочинения, МБ. */
        maxFileMb: 10,
        /** Сколько проверок разрешено за окно. */
        rateLimit: 5,
        /** Окно лимита запросов, мин. */
        rateWindowMinutes: 60,
        /** Срок хранения проверки, дней. */
        retentionDays: 3,
        /** Через сколько минут проверка без результата считается зависшей. */
        staleMinutes: 10,
        /** Число одновременных проверок воркера (статически в `@Processor`). */
        concurrency: 4,
        /** Cron очистки (часовой пояс — Europe/Moscow). */
        purgeCron: '30 3 * * *',
    },
    development: {},
    production: {},
});

/** Настройки, которые нужны use case'ам и адаптерам, в их единицах (мс, байты). */
export interface EssayCheckSettings {
    readonly modelName: string;
    readonly llmTimeoutMs: number;
    readonly maxFileBytes: number;
    readonly rateLimit: number;
    readonly rateWindowMinutes: number;
    readonly retentionDays: number;
    readonly staleMinutes: number;
}

export function essayCheckSettings(): EssayCheckSettings {
    const c = ESSAY_CHECK_CONFIG.base;
    return {
        modelName: c.model,
        llmTimeoutMs: c.llmTimeoutSec * 1000,
        maxFileBytes: c.maxFileMb * BYTES_PER_MB,
        rateLimit: c.rateLimit,
        rateWindowMinutes: c.rateWindowMinutes,
        retentionDays: c.retentionDays,
        staleMinutes: c.staleMinutes,
    };
}
