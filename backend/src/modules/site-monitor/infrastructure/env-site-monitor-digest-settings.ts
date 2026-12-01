import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SiteMonitorDigestSettings } from '../application/ports/site-monitor-digest-settings.port';
import { SiteMonitorSettings } from '../application/ports/site-monitor-settings.port';

/**
 * Настройки сводки: группа из конфигурации модуля, `TELEGRAM_BOT_TOKEN` и `PORTAL_PUBLIC_URL` из env.
 * Значения необязательны, поэтому читаются как `unknown` (типизированный `ConfigService<Env, true>`
 * считает их заданными).
 */
@Injectable()
export class EnvSiteMonitorDigestSettings extends SiteMonitorDigestSettings {
    constructor(
        private readonly config: ConfigService,
        private readonly settings: SiteMonitorSettings,
    ) {
        super();
    }

    get chatId(): bigint | null {
        return this.settings.telegramChatId;
    }

    get botConfigured(): boolean {
        const token: unknown = this.config.get('TELEGRAM_BOT_TOKEN');
        return typeof token === 'string' && token !== '';
    }

    get portalUrl(): string | null {
        const url: unknown = this.config.get('PORTAL_PUBLIC_URL');
        return typeof url === 'string' && url !== '' ? url.replace(/\/+$/, '') : null;
    }

    get reservationMs(): number {
        return this.settings.deliveryReservationMs;
    }
}
