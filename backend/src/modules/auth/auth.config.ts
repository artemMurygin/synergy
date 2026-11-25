import { defineModuleConfig } from '../../shared/config/define-module-config';

/**
 * Настройки модуля auth. Секреты (`JWT_SECRET`) и адреса (`AUTH_ALLOWED_ORIGINS`) остаются в env.
 * Профильных различий нет.
 */
export const AUTH_CONFIG = defineModuleConfig({
    base: {
        /** TTL access-токена (`15m`: число и единица s/m/h/d). */
        accessTtl: '15m',
        /** TTL refresh-сессии. */
        refreshTtl: '14d',
        /** Окно повторного использования отработанного refresh-токена, секунды. */
        refreshGraceSeconds: 10,
        /** Попыток входа за окно. */
        loginMaxAttempts: 15,
        /** Окно подсчёта попыток входа, минуты. */
        loginWindowMinutes: 15,
    },
    development: {},
    production: {},
});
