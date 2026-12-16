/* eslint-disable @typescript-eslint/explicit-function-return-type -- test setup helpers */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../../../shared/errors';
import {
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../../telegram/contracts/group-chat-messenger';
import { BuildPersonalReportUseCase } from '../../../application/personal-report/build-personal-report.use-case';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import { SendTestPersonalReportUseCase } from '../../../application/personal-report/send-test-personal-report.use-case';
import {
    FakeEmployeeMistakesQuery,
    FakeEmployeeScoreQuery,
    FakeGroupChatMessenger,
    FakeKnownEmployeeKeys,
    FakeMistakePhrasing,
    FakeOrgStructure,
    InMemoryPersonalReportRepository,
    makeLogger,
    makeOrgSnapshot,
    makePersonalReportSettings,
} from '../../support/personal-report/in-memory-personal-report-doubles';

const FORMED_AT = new Date('2026-12-16T06:00:00Z');

const setup = (settings: Partial<PersonalReportSettingsPort> = {}) => {
    const org = new FakeOrgStructure(
        makeOrgSnapshot(
            [
                { id: 'd1', name: 'ОП 3', headUserId: 'head-1', parentId: null },
                // не из белого списка
                { id: 'd2', name: 'ОП 4', headUserId: 'head-2', parentId: null },
            ],
            [
                {
                    userId: 'u1',
                    fullName: 'Иванова Анна',
                    email: 'a@x',
                    departmentId: 'd1',
                    isActive: true,
                },
                {
                    userId: 'u2',
                    fullName: 'Петров Сергей',
                    email: 'b@x',
                    departmentId: 'd2',
                    isActive: true,
                },
            ],
        ),
    );
    const scores = new FakeEmployeeScoreQuery();
    scores.rows = [
        { employeeKey: 'a@x', percent: 88.4, callsPeriod: 50, callsDay: 5 },
        { employeeKey: 'b@x', percent: 70, callsPeriod: 20, callsDay: 2 },
    ];
    const mistakes = new FakeEmployeeMistakesQuery();
    mistakes.rows = [
        {
            employeeKey: 'a@x',
            metricId: 'm1',
            title: 'Приветствие',
            count: 2,
            reasons: ['не поздоровался'],
        },
    ];
    const known = new FakeKnownEmployeeKeys();
    known.known = new Set(['a@x', 'b@x']);
    const repo = new InMemoryPersonalReportRepository();
    const phrasing = new FakeMistakePhrasing();
    const messenger = new FakeGroupChatMessenger();
    const resolved = makePersonalReportSettings({ testChatId: -100n, ...settings });
    const logger = makeLogger() as unknown as PinoLogger;
    const build = new BuildPersonalReportUseCase(
        org,
        known,
        scores,
        mistakes,
        repo,
        phrasing,
        resolved,
        logger,
    );
    const useCase = new SendTestPersonalReportUseCase(build, messenger, resolved, logger);
    return { useCase, scores, mistakes, repo, phrasing, messenger };
};

const base = { departmentId: 'd1', formedAt: FORMED_AT, dryRun: false, llm: true, debug: false };

describe('SendTestPersonalReportUseCase', () => {
    it('без chatId шлёт в тестовый чат из конфига, не руководителю', async () => {
        const { useCase, messenger } = setup();

        const result = await useCase.execute(base);

        expect(result.outcome).toBe('sent');
        expect(result.parts.length).toBeGreaterThan(0);
        expect(result.messageIds).toHaveLength(result.parts.length);
        expect(messenger.sent.map((m) => m.chatId)).toEqual(result.parts.map(() => -100n));
        expect(messenger.sent[0]?.html).toContain('Иванова Анна');
    });

    it('с chatId шлёт в указанный чат', async () => {
        const { useCase, messenger } = setup();
        await useCase.execute({ ...base, chatId: 777n });
        expect(messenger.sent.every((m) => m.chatId === 777n)).toBe(true);
    });

    it('отдел вне белого списка тоже поддерживается', async () => {
        const { useCase } = setup();
        const result = await useCase.execute({ ...base, departmentId: 'd2' });
        expect(result.outcome).toBe('sent');
    });

    it('неизвестный отдел — not found, ничего не отправляется', async () => {
        const { useCase, messenger } = setup();
        await expect(useCase.execute({ ...base, departmentId: 'nope' })).rejects.toThrow(
            NotFoundError,
        );
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('не обращается к репозиторию: ничего не сохраняет', async () => {
        const { useCase, repo } = setup();
        await useCase.execute(base);
        expect(repo.createCalls).toBe(0);
        expect(repo.saveCalls).toBe(0);
        expect(repo.rows.size).toBe(0);
    });

    it('dryRun возвращает части без отправки', async () => {
        const { useCase, messenger } = setup();
        const result = await useCase.execute({ ...base, dryRun: true });
        expect(result.outcome).toBe('dry_run');
        expect(result.parts.length).toBeGreaterThan(0);
        expect(result.messageIds).toEqual([]);
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('llm:false — фолбэк без вызова LLM', async () => {
        const { useCase, phrasing } = setup();
        const result = await useCase.execute({ ...base, dryRun: true, llm: false });
        expect(phrasing.phrase).not.toHaveBeenCalled();
        expect(result.parts.join('\n')).toContain('Приветствие');
    });

    it('debug возвращает вход и выход LLM; без debug поля llm нет', async () => {
        const { useCase } = setup();
        const withDebug = await useCase.execute({ ...base, dryRun: true, debug: true });
        expect(withDebug.llm).toHaveLength(1);
        expect(withDebug.llm?.[0]?.employee).toBe('Иванова Анна');
        expect(withDebug.llm?.[0]?.input.items[0]?.criterionId).toBe('m1');
        expect(withDebug.llm?.[0]?.output?.items[0]?.text).toBe('текст m1');

        const without = await useCase.execute({ ...base, dryRun: true });
        expect(without.llm).toBeUndefined();
    });

    it('ошибка Telegram — failed с причиной, без повторов', async () => {
        const { useCase, messenger } = setup();
        messenger.error = new GroupChatUnavailableError('bot blocked');

        const result = await useCase.execute(base);

        expect(result.outcome).toBe('failed');
        expect(result.failureReason).toContain('bot blocked');
        expect(messenger.send).toHaveBeenCalledTimes(1);
    });

    it('временная ошибка Telegram тоже не повторяется', async () => {
        const { useCase, messenger } = setup();
        messenger.error = new GroupChatTransientError('429', 1000);
        const result = await useCase.execute(base);
        expect(result.outcome).toBe('failed');
        expect(messenger.send).toHaveBeenCalledTimes(1);
    });

    it('бот не настроен — failed без отправки', async () => {
        const { useCase, messenger } = setup({ isBotConfigured: false });
        const result = await useCase.execute(base);
        expect(result.outcome).toBe('failed');
        expect(result.failureReason).toBe('bot_not_configured');
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('нет звонков за вчера — no_calls, ничего не отправляется', async () => {
        const { useCase, scores, messenger } = setup();
        scores.rows = [];
        const result = await useCase.execute(base);
        expect(result.outcome).toBe('no_calls');
        expect(result.parts).toEqual([]);
        expect(messenger.send).not.toHaveBeenCalled();
    });
});
