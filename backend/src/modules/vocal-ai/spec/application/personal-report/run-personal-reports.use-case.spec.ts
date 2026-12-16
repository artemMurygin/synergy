/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/require-await -- test setup helpers */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import { GroupChatTransientError } from '../../../../telegram/contracts/group-chat-messenger';
import { BuildPersonalReportUseCase } from '../../../application/personal-report/build-personal-report.use-case';
import { DeliverPersonalReportUseCase } from '../../../application/personal-report/deliver-personal-report.use-case';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import { RunPersonalReportsUseCase } from '../../../application/personal-report/run-personal-reports.use-case';
import type { OrgEmployee } from '../../../domain/analytics/org-snapshot';
import {
    FakeEmployeeMistakesQuery,
    FakeEmployeeScoreQuery,
    FakeGroupChatMessenger,
    FakeKnownEmployeeKeys,
    FakeMistakePhrasing,
    FakeOrgStructure,
    FakeTelegramRecipientLookup,
    FixedClock,
    InMemoryPersonalReportRepository,
    makeLogger,
    makeOrgSnapshot,
    makePersonalReportSettings,
} from '../../support/personal-report/in-memory-personal-report-doubles';

const FORMED_AT = new Date('2026-12-16T06:00:00Z');
const DATE = '2026-12-16';

const emp = (
    userId: string,
    fullName: string,
    email: string,
    departmentId: string,
): OrgEmployee => ({
    userId,
    fullName,
    email,
    departmentId,
    isActive: true,
});

const setup = (settings: Partial<PersonalReportSettingsPort> = {}) => {
    const s = makePersonalReportSettings({
        recipientUserIds: new Set(['head-1', 'head-2']),
        ...settings,
    });
    const org = new FakeOrgStructure(
        makeOrgSnapshot(
            [
                { id: 'd1', name: 'ОП 1', headUserId: 'head-1', parentId: null },
                { id: 'd2', name: 'ОП 2', headUserId: 'head-1', parentId: null },
                { id: 'd3', name: 'ОП 3', headUserId: 'head-2', parentId: null },
                { id: 'd4', name: 'ОП 4', headUserId: 'head-3', parentId: null },
                { id: 'd5', name: 'ОП 5', headUserId: null, parentId: null },
            ],
            [
                emp('head-1', 'Рук Один', 'h1@x', 'd1'),
                emp('head-2', 'Рук Два', 'h2@x', 'd3'),
                emp('u1', 'Иванова', 'a1@x', 'd1'),
                emp('u2', 'Петров', 'a2@x', 'd2'),
                emp('u3', 'Сидоров', 'a3@x', 'd3'),
            ],
        ),
    );
    const scores = new FakeEmployeeScoreQuery();
    scores.rows = [
        { employeeKey: 'a1@x', percent: 80, callsPeriod: 5, callsDay: 2 },
        { employeeKey: 'a2@x', percent: 70, callsPeriod: 5, callsDay: 2 },
        { employeeKey: 'a3@x', percent: 60, callsPeriod: 5, callsDay: 2 },
    ];
    const mistakes = new FakeEmployeeMistakesQuery();
    mistakes.rows = [
        { employeeKey: 'a1@x', metricId: 'm1', title: 'Бюджет', count: 1, reasons: ['r'] },
    ];
    const known = new FakeKnownEmployeeKeys();
    known.known = new Set(['h1@x', 'h2@x', 'a1@x', 'a2@x', 'a3@x']);
    const repo = new InMemoryPersonalReportRepository();
    const phrasing = new FakeMistakePhrasing();
    const logger = makeLogger();
    const log = logger as unknown as PinoLogger;
    const build = new BuildPersonalReportUseCase(
        org,
        known,
        scores,
        mistakes,
        repo,
        phrasing,
        s,
        log,
    );
    const telegram = new FakeTelegramRecipientLookup();
    telegram.links.set('head-1', { chatId: 111n, notificationsEnabled: true });
    telegram.links.set('head-2', { chatId: 222n, notificationsEnabled: true });
    const messenger = new FakeGroupChatMessenger();
    const clock = new FixedClock(new Date('2026-12-16T06:00:05Z'));
    const deliver = new DeliverPersonalReportUseCase(repo, org, telegram, messenger, s, clock, log);
    const useCase = new RunPersonalReportsUseCase(org, build, deliver, repo, s, clock, log);
    return {
        org,
        scores,
        repo,
        phrasing,
        messenger,
        telegram,
        build,
        deliver,
        useCase,
        logger,
        known,
    };
};

describe('RunPersonalReportsUseCase', () => {
    it('обходит отделы белого списка по headUserId; руководитель двух отделов — два отчёта', async () => {
        const { useCase, messenger, repo } = setup();
        const result = await useCase.execute({ formedAt: FORMED_AT, send: true });

        expect(result.map((r) => r.departmentId)).toEqual(['d1', 'd2', 'd3']);
        expect(result.every((r) => r.outcome === 'sent' && r.status === 'sent')).toBe(true);
        expect([...repo.rows.keys()].sort()).toEqual([`${DATE}|d1`, `${DATE}|d2`, `${DATE}|d3`]);
        expect(messenger.sent.filter((m) => m.chatId === 111n)).toHaveLength(2);
        expect(messenger.sent.filter((m) => m.chatId === 222n)).toHaveLength(1);
    });

    it('пустой белый список: ничего не формируется', async () => {
        const { useCase, repo, messenger } = setup({ recipientUserIds: new Set() });
        expect(await useCase.execute({ formedAt: FORMED_AT, send: true })).toEqual([]);
        expect(repo.rows.size).toBe(0);
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('departmentIds вне белого списка — ошибка запроса, ничего не создаётся', async () => {
        const { useCase, repo } = setup();
        await expect(
            useCase.execute({ formedAt: FORMED_AT, send: true, departmentIds: ['d1', 'd4'] }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
        expect(repo.rows.size).toBe(0);
    });

    it('departmentIds ограничивает обход', async () => {
        const { useCase } = setup();
        const result = await useCase.execute({
            formedAt: FORMED_AT,
            send: true,
            departmentIds: ['d3'],
        });
        expect(result.map((r) => r.departmentId)).toEqual(['d3']);
    });

    it('повторный запуск за дату не пересчитывает и не вызывает LLM', async () => {
        const { useCase, phrasing, scores, messenger } = setup();
        await useCase.execute({ formedAt: FORMED_AT, send: true });
        const llmCalls = phrasing.phrase.mock.calls.length;
        const scoreCalls = scores.calls.length;
        messenger.send.mockClear();

        const again = await useCase.execute({ formedAt: FORMED_AT, send: true });
        expect(phrasing.phrase.mock.calls).toHaveLength(llmCalls);
        expect(scores.calls).toHaveLength(scoreCalls);
        expect(messenger.send).not.toHaveBeenCalled();
        expect(again.every((r) => r.outcome === 'already_handled')).toBe(true);
    });

    it('нет оценённых звонков: skipped, снимков нет, ничего не отправляется', async () => {
        const { useCase, scores, repo, messenger } = setup();
        scores.rows = [];
        const result = await useCase.execute({
            formedAt: FORMED_AT,
            send: true,
            departmentIds: ['d1'],
        });

        expect(result).toEqual([{ departmentId: 'd1', outcome: 'no_calls', status: 'skipped' }]);
        const stored = await repo.find(DATE, 'd1');
        expect(stored?.failureReason).toBe('no_calls');
        expect(stored?.employees).toEqual([]);
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('send=false: новые отчёты skipped manual_no_send со снимками, без отправки', async () => {
        const { useCase, repo, messenger } = setup();
        const result = await useCase.execute({ formedAt: FORMED_AT, send: false });

        expect(result.map((r) => [r.outcome, r.status])).toEqual([
            ['saved', 'skipped'],
            ['saved', 'skipped'],
            ['saved', 'skipped'],
        ]);
        const stored = await repo.find(DATE, 'd1');
        expect(stored?.failureReason).toBe('manual_no_send');
        expect(stored?.employees.map((e) => e.employeeKey)).toEqual(['a1@x']);
        expect(messenger.send).not.toHaveBeenCalled();

        // позже отправка за ту же дату не происходит
        const later = await useCase.execute({ formedAt: FORMED_AT, send: true });
        expect(later.every((r) => r.outcome === 'already_handled')).toBe(true);
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('send=false: сохранённый отчёт не меняется', async () => {
        const { useCase, repo } = setup();
        await useCase.execute({ formedAt: FORMED_AT, send: true, departmentIds: ['d1'] });
        const before = (await repo.find(DATE, 'd1'))?.snapshot();
        const result = await useCase.execute({
            formedAt: FORMED_AT,
            send: false,
            departmentIds: ['d1'],
        });

        expect(result).toEqual([{ departmentId: 'd1', outcome: 'already_exists', status: 'sent' }]);
        expect((await repo.find(DATE, 'd1'))?.snapshot()).toEqual(before);
    });

    it('временная ошибка одного отдела не мешает остальным; результат содержит retryAfterMs', async () => {
        const { useCase, messenger } = setup();
        messenger.send.mockImplementation(async (m) => {
            if (m.chatId === 222n) throw new GroupChatTransientError('429', 9000);
            messenger.sent.push(m);
            return { messageId: 1n };
        });
        const result = await useCase.execute({ formedAt: FORMED_AT, send: true });

        expect(result).toEqual([
            { departmentId: 'd1', outcome: 'sent', status: 'sent' },
            { departmentId: 'd2', outcome: 'sent', status: 'sent' },
            { departmentId: 'd3', outcome: 'retry_later', status: 'pending', retryAfterMs: 9000 },
        ]);
    });

    it('сбой сохранения после отправленной части: отдел failed, остальные отделы обрабатываются', async () => {
        const { useCase, repo, messenger, logger } = setup();
        const original = repo.save.bind(repo);
        vi.spyOn(repo, 'save').mockImplementation(async (r) => {
            if (r.department.id === 'd1' && r.sentParts > 0) throw new Error('db down');
            await original(r);
        });
        const result = await useCase.execute({ formedAt: FORMED_AT, send: true });

        expect(result).toEqual([
            { departmentId: 'd1', outcome: 'failed', status: 'sending', permanentFailure: true },
            { departmentId: 'd2', outcome: 'sent', status: 'sent' },
            { departmentId: 'd3', outcome: 'sent', status: 'sent' },
        ]);
        expect(messenger.sent.map((m) => m.chatId)).toEqual([111n, 111n, 222n]);
        expect(await repo.find(DATE, 'd3')).not.toBeNull();
        expect(logger.error).toHaveBeenCalledWith(
            expect.objectContaining({ departmentId: 'd1', date: DATE }),
            expect.any(String),
        );
    });

    it('excludeDepartmentIds: отдел пропускается без поиска, расчёта и доставки', async () => {
        const { useCase, messenger, repo } = setup();
        const result = await useCase.execute({
            formedAt: FORMED_AT,
            send: true,
            excludeDepartmentIds: ['d1'],
        });

        expect(result.map((r) => r.departmentId)).toEqual(['d2', 'd3']);
        expect(await repo.find(DATE, 'd1')).toBeNull();
        expect(messenger.sent.map((m) => m.chatId)).toEqual([111n, 222n]);
    });
});
