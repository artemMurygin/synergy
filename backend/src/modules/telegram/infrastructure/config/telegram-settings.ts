import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../../../shared/config/env.schema';
import { ArgumentNotProvidedError, ArgumentOutOfRangeError } from '../../../../shared/errors';
import type { OutboxSettings } from '../../../../shared/outbox/infrastructure/outbox-settings';
import { configProfile } from '../../../../shared/config/config-profile';
import { TELEGRAM_CONFIG, type TelegramEnv } from '../../telegram.config';
import { normalizeBotUsername } from '../../domain/bot-username';
import {
    TelegramSettingsPort,
    type TelegramUpdatesMode,
    type TelegramWebhookSettings,
} from '../../application/ports/telegram-settings.port';

const REDACTED = '[redacted]';
const TRAILING_SLASHES = /\/+$/;

export interface TelegramSettingsValues {
    readonly botToken: string | undefined;
    readonly botUsername: string | undefined;
    readonly updatesMode: TelegramUpdatesMode;
    readonly webhookUrl: string | undefined;
    readonly webhookSecret: string | undefined;
    readonly linkTokenTtlSeconds: number;
    readonly deliveryReservationMs: number;
    readonly apiBaseUrl: string;
    readonly portalUrl?: string | undefined;
    readonly outboxHandlerTimeoutMs: number;
}

export class TelegramSettings extends TelegramSettingsPort {
    readonly botUsername: string | null;
    readonly updatesMode: TelegramUpdatesMode;
    readonly webhook: TelegramWebhookSettings | null;
    readonly linkTokenTtlSeconds: number;
    readonly deliveryReservationMs: number;
    readonly apiBaseUrl: string;
    readonly portalUrl: string | null;
    readonly #botToken: string | null;

    constructor(values: TelegramSettingsValues) {
        super();
        if (values.deliveryReservationMs <= values.outboxHandlerTimeoutMs) {
            throw new ArgumentOutOfRangeError(
                'Telegram delivery reservation must be longer than the outbox handler timeout',
                undefined,
                {
                    deliveryReservationMs: values.deliveryReservationMs,
                    handlerTimeoutMs: values.outboxHandlerTimeoutMs,
                },
            );
        }
        this.#botToken = values.botToken ?? null;
        this.botUsername = configuredBotUsername(values.botUsername);
        this.updatesMode = values.updatesMode;
        this.webhook = resolveWebhook(values);
        this.linkTokenTtlSeconds = values.linkTokenTtlSeconds;
        this.deliveryReservationMs = values.deliveryReservationMs;
        this.apiBaseUrl = values.apiBaseUrl.replace(TRAILING_SLASHES, '');
        this.portalUrl = configuredPortalUrl(values.portalUrl);
    }

    get botToken(): string | null {
        return this.#botToken;
    }

    isConfigured(): boolean {
        return this.#botToken !== null && this.botUsername !== null && this.updatesMode !== 'off';
    }

    toJSON(): Record<string, unknown> {
        return {
            botToken: this.#botToken === null ? null : REDACTED,
            botUsername: this.botUsername,
            updatesMode: this.updatesMode,
            webhook: this.webhook === null ? null : { url: this.webhook.url, secret: REDACTED },
            linkTokenTtlSeconds: this.linkTokenTtlSeconds,
            deliveryReservationMs: this.deliveryReservationMs,
            apiBaseUrl: this.apiBaseUrl,
            portalUrl: this.portalUrl,
        };
    }

    static fromConfig(config: ConfigService<Env, true>, outbox: OutboxSettings): TelegramSettings {
        const profile = TELEGRAM_CONFIG.forProfile(configProfile(config));
        const get = <K extends keyof TelegramEnv>(key: K): TelegramEnv[K] =>
            config.get(key, { infer: true });
        return new TelegramSettings({
            botToken: get('TELEGRAM_BOT_TOKEN'),
            botUsername: profile.botUsername,
            updatesMode: profile.updatesMode,
            webhookUrl: get('TELEGRAM_WEBHOOK_URL'),
            webhookSecret: get('TELEGRAM_WEBHOOK_SECRET'),
            linkTokenTtlSeconds: profile.linkTokenTtlSeconds,
            deliveryReservationMs: profile.deliveryReservationMs,
            apiBaseUrl: get('TELEGRAM_API_BASE_URL'),
            portalUrl: get('PORTAL_PUBLIC_URL'),
            outboxHandlerTimeoutMs: outbox.handlerTimeoutMs,
        });
    }
}

function configuredPortalUrl(portalUrl: string | undefined): string | null {
    if (portalUrl === undefined) return null;
    const normalized = portalUrl.replace(TRAILING_SLASHES, '');
    return normalized === '' ? null : normalized;
}

function configuredBotUsername(botUsername: string | undefined): string | null {
    if (botUsername === undefined) return null;
    const normalized = normalizeBotUsername(botUsername);
    return normalized === '' ? null : normalized;
}

function resolveWebhook(values: TelegramSettingsValues): TelegramWebhookSettings | null {
    if (values.updatesMode !== 'webhook') return null;
    if (values.webhookUrl === undefined) {
        throw new ArgumentNotProvidedError(
            'TELEGRAM_WEBHOOK_URL is required in Telegram webhook mode',
        );
    }
    if (values.webhookSecret === undefined) {
        throw new ArgumentNotProvidedError(
            'TELEGRAM_WEBHOOK_SECRET is required in Telegram webhook mode',
        );
    }
    return { url: values.webhookUrl, secret: values.webhookSecret };
}
