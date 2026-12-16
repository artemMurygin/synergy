/* eslint-disable @typescript-eslint/explicit-function-return-type -- test setup helpers */
import { describe, expect, it } from 'vitest';
import { ListPersonalReportRecipientsUseCase } from '../../../application/personal-report/list-personal-report-recipients.use-case';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import type { OrgEmployee } from '../../../domain/analytics/org-snapshot';
import {
    FakeEmployeeMistakesQuery,
    FakeEmployeeScoreQuery,
    FakeGroupChatMessenger,
    FakeKnownEmployeeKeys,
    FakeMistakePhrasing,
    FakeOrgStructure,
    FakeTelegramRecipientLookup,
    makeOrgSnapshot,
    makePersonalReportSettings,
} from '../../support/personal-report/in-memory-personal-report-doubles';

const emp = (
    userId: string,
    fullName: string,
    email: string | null,
    extra: Partial<OrgEmployee> = {},
): OrgEmployee => ({ userId, fullName, email, departmentId: 'd1', isActive: true, ...extra });

const setup = (settings: Partial<PersonalReportSettingsPort> = {}) => {
    const org = new FakeOrgStructure(
        makeOrgSnapshot(
            [
                { id: 'd1', name: 'ОП 3', headUserId: 'head-1', parentId: null },
                { id: 'd2', name: 'ОП 4', headUserId: 'head-2', parentId: null },
                { id: 'd3', name: 'Без руководителя', headUserId: null, parentId: null },
            ],
            [
                emp('head-1', 'Руководитель Р', 'head@x'),
                emp('u1', 'Иванова Анна', 'A@x'),
                emp('u2', 'Козлов Олег', null),
                emp('u3', 'Призрак Иван', 'ghost@x'),
                emp('u4', 'Уволен Иван', null, { isActive: false }),
                emp('head-2', 'Другой Р', 'h2@x', { departmentId: 'd2' }),
            ],
        ),
    );
    const known = new FakeKnownEmployeeKeys();
    known.known = new Set(['head@x', 'a@x']);
    const telegram = new FakeTelegramRecipientLookup();
    const scores = new FakeEmployeeScoreQuery();
    const mistakes = new FakeEmployeeMistakesQuery();
    const phrasing = new FakeMistakePhrasing();
    const messenger = new FakeGroupChatMessenger();
    const useCase = new ListPersonalReportRecipientsUseCase(
        org,
        known,
        telegram,
        makePersonalReportSettings({ recipientUserIds: new Set(['head-1']), ...settings }),
    );
    return { useCase, telegram, scores, mistakes, phrasing, messenger };
};

describe('ListPersonalReportRecipientsUseCase', () => {
    it('возвращает только отделы белого списка с руководителем, связанными и несвязанными', async () => {
        const { useCase, telegram } = setup();
        telegram.links.set('head-1', { chatId: 5n, notificationsEnabled: true });

        const rows = await useCase.execute();

        expect(rows).toHaveLength(1);
        const row = rows[0];
        expect(row.departmentId).toBe('d1');
        expect(row.departmentName).toBe('ОП 3');
        expect(row.head).toEqual({ userId: 'head-1', fullName: 'Руководитель Р' });
        expect(row.readiness).toBe('ok');
        expect(row.linkedCount).toBe(2);
        expect(row.unlinked).toEqual([
            { id: 'u2', name: 'Козлов Олег', reason: 'no_email' },
            { id: 'u3', name: 'Призрак Иван', reason: 'email_not_in_calls' },
        ]);
    });

    it('РОП без привязки Telegram — not_linked, выключенные уведомления — notifications_off', async () => {
        const first = setup();
        expect((await first.useCase.execute())[0]?.readiness).toBe('not_linked');

        const second = setup();
        second.telegram.links.set('head-1', { chatId: 5n, notificationsEnabled: false });
        expect((await second.useCase.execute())[0]?.readiness).toBe('notifications_off');
    });

    it('бот не настроен — bot_not_configured', async () => {
        const { useCase } = setup({ isBotConfigured: false });
        expect((await useCase.execute())[0]?.readiness).toBe('bot_not_configured');
    });

    it('не вызывает LLM, мессенджер и запросы оценок/ошибок', async () => {
        const { useCase, telegram, scores, mistakes, phrasing, messenger } = setup();
        telegram.links.set('head-1', { chatId: 5n, notificationsEnabled: true });

        await useCase.execute();

        expect(phrasing.phrase).not.toHaveBeenCalled();
        expect(messenger.send).not.toHaveBeenCalled();
        expect(scores.calls).toHaveLength(0);
        expect(mistakes.calls).toHaveLength(0);
    });

    it('пустой белый список — пустой ответ', async () => {
        const { useCase } = setup({ recipientUserIds: new Set() });
        expect(await useCase.execute()).toEqual([]);
    });
});
