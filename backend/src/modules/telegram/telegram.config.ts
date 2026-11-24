import { defineModuleConfig } from '../../shared/config/define-module-config';
import type { Env } from '../../shared/config/env.schema';
import type { TelegramUpdatesMode } from './application/ports/telegram-settings.port';

/**
 * Переменные env, нужные модулю Telegram: секреты и URL развёртывания.
 * Остальные настройки модуля — в `TELEGRAM_CONFIG`.
 */
export type TelegramEnv = Pick<
    Env,
    | 'NODE_ENV'
    | 'TELEGRAM_BOT_TOKEN'
    | 'TELEGRAM_WEBHOOK_URL'
    | 'TELEGRAM_WEBHOOK_SECRET'
    | 'TELEGRAM_API_BASE_URL'
    | 'PORTAL_PUBLIC_URL'
>;

export const TELEGRAM_CONFIG = defineModuleConfig({
    base: {
        botUsername: 'Synergy_kd_assistant_bot',
        linkTokenTtlSeconds: 600,
        deliveryReservationMs: 120_000,
    },
    development: { updatesMode: 'off' as TelegramUpdatesMode },
    production: { updatesMode: 'webhook' as TelegramUpdatesMode },
});
