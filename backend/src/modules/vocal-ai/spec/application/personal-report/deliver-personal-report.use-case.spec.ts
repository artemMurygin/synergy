/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/require-await -- test setup helpers */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { PermanentDeliveryError } from '../../../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../../telegram/contracts/group-chat-messenger';
import { DeliverPersonalReportUseCase } from '../../../application/personal-report/deliver-personal-report.use-case';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import {
    FakeGroupChatMessenger,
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
const NOW = new Date('2026-12-16T06:00:05Z');

const makeReport = (parts: string[] = ['p1', 'p2', 'p3']): PersonalQualityReport =>
    PersonalQualityReport.create({
        reportDate: DATE,
        department: ReportDepartment.create('d1', 'ОП 3'),
        headUserId: 'head-1',
        period: ReportPeriod.forFormation(FORMED_AT),
        day: ReportDay.forFormation(FORMED_AT),
        employees: [
            EmployeeDayResult.create({
                employeeKey: 'a@x',
                fullName: 'Иванова',
                score: QualityScore.fromPercent(88),
                callsPeriod: 10,
                callsDay: 2,
                baseline: null,
                mistakes: [],
                phrasing: 'none',
            }),
        ],
        unlinked: [],
        parts,
    });

const setup = (settings: Partial<PersonalReportSettingsPort> = {}, headActive = true) => {
    const repo = new InMemoryPersonalReportRepository();
    repo.seed(makeReport());
    const org = new FakeOrgStructure(
        makeOrgSnapshot(
            [{ id: 'd1', name: 'ОП 3', headUserId: 'head-1', parentId: null }],
            [
                {
                    userId: 'head-1',
                    fullName: 'Руководитель',
                    email: 'head@x',
                    departmentId: 'd1',
                    isActive: headActive,
                },
            ],
        ),
    );
    const telegram = new FakeTelegramRecipientLookup();
    telegram.links.set('head-1', { chatId: 555n, notificationsEnabled: true });
    const messenger = new FakeGroupChatMessenger();
    const clock = new FixedClock(NOW);
    const logger = makeLogger();
    const useCase = new DeliverPersonalReportUseCase(
        repo,
        org,
        telegram,
        messenger,
        makePersonalReportSettings(settings),
        clock,
        logger as unknown as PinoLogger,
    );
    const run = () => useCase.execute({ reportDate: DATE, departmentId: 'd1', now: NOW });
    const stored = async () => {
        const r = await repo.find(DATE, 'd1');
        if (r === null) throw new Error('no report');
        return r;
    };
    return { repo, telegram, messenger, clock, logger, useCase, run, stored };
};

describe('DeliverPersonalReportUseCase', () => {
    it('отправляет части по порядку руководителю и сохраняет sent', async () => {
        const { run, messenger, stored, repo } = setup();
        expect(await run()).toBe('sent');

        expect(messenger.sent.map((m) => m.html)).toEqual(['p1', 'p2', 'p3']);
        expect(messenger.sent.every((m) => m.chatId === 555n)).toBe(true);
        const r = await stored();
        expect(r.status).toBe('sent');
        expect(r.sentParts).toBe(3);
        expect(r.messageIds).toEqual([100n, 100n, 100n]);
        expect(repo.saveCalls).toBeGreaterThanOrEqual(3);
    });

    it('повторный вызов после sent: already_handled, ничего не отправляется', async () => {
        const { run, messenger } = setup();
        await run();
        messenger.send.mockClear();
        expect(await run()).toBe('already_handled');
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('отчёта нет: already_handled', async () => {
        const { repo, run } = setup();
        repo.rows.clear();
        expect(await run()).toBe('already_handled');
    });

    it('свежий резерв другой доставки: retryAfterMs до конца резерва', async () => {
        const { repo, run } = setup();
        const r = await repo.find(DATE, 'd1');
        r?.reserve(new Date(NOW.getTime() - 20_000));
        if (r) repo.seed(r);
        const result = await run();
        expect(result).toEqual({ retryAfterMs: 100_000 });
    });

    it('протухший резерв перехватывается', async () => {
        const { repo, run } = setup();
        const r = await repo.find(DATE, 'd1');
        r?.reserve(new Date(NOW.getTime() - 500_000));
        if (r) repo.seed(r);
        expect(await run()).toBe('sent');
    });

    it.each([
        ['bot_not_configured', { isBotConfigured: false }, null, true],
        ['head_inactive', {}, null, false],
        ['not_linked', {}, 'unlink', true],
        ['notifications_off', {}, 'off', true],
    ] as const)(
        'не готов (%s): skipped с причиной и предупреждением',
        async (reason, settings, link, active) => {
            const { run, telegram, messenger, stored, logger } = setup(settings, active);
            if (link === 'unlink') telegram.links.clear();
            if (link === 'off')
                telegram.links.set('head-1', { chatId: 555n, notificationsEnabled: false });

            expect(await run()).toBe('skipped');
            expect(messenger.send).not.toHaveBeenCalled();
            const r = await stored();
            expect(r.status).toBe('skipped');
            expect(r.failureReason).toBe(reason);
            expect(logger.warn).toHaveBeenCalled();
        },
    );

    it('временная ошибка на второй части: pending, sentParts=1, retryAfterMs; повтор продолжает со второй', async () => {
        const { run, messenger, stored } = setup();
        let n = 0;
        messenger.send.mockImplementation(async (m) => {
            n += 1;
            if (n === 2) throw new GroupChatTransientError('429', 7000);
            messenger.sent.push(m);
            return { messageId: BigInt(100 + n) };
        });

        expect(await run()).toEqual({ retryAfterMs: 7000 });
        let r = await stored();
        expect(r.status).toBe('pending');
        expect(r.sentParts).toBe(1);
        expect(r.messageIds).toEqual([101n]);

        expect(await run()).toBe('sent');
        expect(messenger.sent.map((m) => m.html)).toEqual(['p1', 'p2', 'p3']);
        r = await stored();
        expect(r.status).toBe('sent');
        expect(r.sentParts).toBe(3);
    });

    it('временная ошибка без retry_after: пауза по умолчанию', async () => {
        const { run, messenger } = setup();
        messenger.error = new GroupChatTransientError('5xx');
        expect(await run()).toEqual({ retryAfterMs: 30_000 });
    });

    it.each([
        ['chat_unavailable', new GroupChatUnavailableError('blocked')],
        ['rejected: bad', new GroupChatRejectedError('bad')],
        ['permanent: oops', new GroupChatPermanentError('oops')],
        ['permanent: weird', new Error('weird')],
    ])('постоянная ошибка (%s): failed с причиной, лог error', async (reason, error) => {
        const { run, messenger, stored, logger } = setup();
        messenger.error = error;
        expect(await run()).toBe('failed');
        const r = await stored();
        expect(r.status).toBe('failed');
        expect(r.failureReason).toBe(reason);
        expect(logger.error).toHaveBeenCalled();
    });

    it('сбой сохранения после отправки части: PermanentDeliveryError, часть не дублируется', async () => {
        const { run, repo, messenger } = setup();
        repo.failSaves = 10;
        await expect(run()).rejects.toBeInstanceOf(PermanentDeliveryError);
        expect(messenger.sent.map((m) => m.html)).toEqual(['p1']);
    });
});
