/** Настройки сводки в Telegram-группу; значения берутся из env и конфигурации модуля. */
export abstract class SiteMonitorDigestSettings {
    /** `telegramChatId` из `site-monitor.config.ts`; null — группа не настроена. */
    abstract readonly chatId: bigint | null;
    /** Задан ли `TELEGRAM_BOT_TOKEN`. */
    abstract readonly botConfigured: boolean;
    /** `PORTAL_PUBLIC_URL` без завершающего `/`; null — адрес портала не задан. */
    abstract readonly portalUrl: string | null;
    /** Через сколько резерв `sending` считается протухшим. */
    abstract readonly reservationMs: number;
}
