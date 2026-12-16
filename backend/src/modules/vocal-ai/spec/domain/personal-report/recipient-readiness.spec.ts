import { describe, expect, it } from 'vitest';
import type { OrgEmployee } from '../../../domain/analytics/org-snapshot';
import {
    resolveReadiness,
    type TelegramLinkState,
} from '../../../domain/personal-report/recipient-readiness';

const head = (isActive = true): OrgEmployee => ({
    userId: 'u1',
    fullName: 'РОП',
    email: 'rop@x.ru',
    departmentId: 'd1',
    isActive,
});
const link = (notificationsEnabled = true): TelegramLinkState => ({
    chatId: 1n,
    notificationsEnabled,
});

describe('resolveReadiness', () => {
    it('бот не настроен имеет приоритет', () => {
        expect(resolveReadiness({ isBotConfigured: false, head: null, link: null })).toBe(
            'bot_not_configured',
        );
    });

    it('нет сотрудника или неактивен -> head_inactive', () => {
        expect(resolveReadiness({ isBotConfigured: true, head: null, link: link() })).toBe(
            'head_inactive',
        );
        expect(resolveReadiness({ isBotConfigured: true, head: head(false), link: null })).toBe(
            'head_inactive',
        );
    });

    it('нет привязки -> not_linked', () => {
        expect(resolveReadiness({ isBotConfigured: true, head: head(), link: null })).toBe(
            'not_linked',
        );
    });

    it('уведомления выключены -> notifications_off', () => {
        expect(resolveReadiness({ isBotConfigured: true, head: head(), link: link(false) })).toBe(
            'notifications_off',
        );
    });

    it('всё готово -> ok', () => {
        expect(resolveReadiness({ isBotConfigured: true, head: head(), link: link() })).toBe('ok');
    });
});
