import type { OrgEmployee } from '../analytics/org-snapshot';

export type RecipientReadiness =
    'ok' | 'not_linked' | 'notifications_off' | 'head_inactive' | 'bot_not_configured';

export interface TelegramLinkState {
    chatId: bigint;
    notificationsEnabled: boolean;
}

/** Готовность доставки руководителю; порядок проверок фиксирован (design D2). */
export const resolveReadiness = (input: {
    isBotConfigured: boolean;
    head: OrgEmployee | null;
    link: TelegramLinkState | null;
}): RecipientReadiness => {
    if (!input.isBotConfigured) return 'bot_not_configured';
    if (input.head?.isActive !== true) return 'head_inactive';
    if (input.link === null) return 'not_linked';
    if (!input.link.notificationsEnabled) return 'notifications_off';
    return 'ok';
};
