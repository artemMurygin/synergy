import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi, type Mock } from 'vitest';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../../telegram/contracts/group-chat-messenger';
import { SendDailyQualityReportUseCase } from '../../../application/quality-report/send-daily-quality-report.use-case';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';
import {
    FakeGroupChatMessenger,
    FakeQualityScoreQuery,
    FixedClock,
    InMemoryDailyQualityReportRepository,
    makeQualityReportSettings,
} from '../../support/quality-report/in-memory-quality-report-doubles';
import type { QualityReportSettingsPort } from '../../../application/quality-report/quality-report-settings.port';

const FORMED_AT = new Date('2026-12-07T06:00:00Z'); // 09:00 МСК, 7 декабря
const DATE = '2026-12-07';

const setup = (
    settings: Partial<QualityReportSettingsPort> = {},
): {
    repo: InMemoryDailyQualityReportRepository;
    query: FakeQualityScoreQuery;
    messenger: FakeGroupChatMessenger;
    clock: FixedClock;
    logger: { setContext: Mock; warn: Mock; error: Mock; info: Mock };
    useCase: SendDailyQualityReportUseCase;
} => {
    const repo = new InMemoryDailyQualityReportRepository();
    const query = new FakeQualityScoreQuery();
    query.result = {
        company: { percent: 76.3, calls: 40 },
        departments: [
            { fieldValue: '10', percent: 82.2, calls: 20 },
            { fieldValue: '12', percent: 68.4, calls: 20 },
        ],
    };
    const messenger = new FakeGroupChatMessenger();
    const clock = new FixedClock(new Date('2026-12-07T06:00:05Z'));
    const logger = { setContext: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() };
    const useCase = new SendDailyQualityReportUseCase(
        repo,
        query,
        messenger,
        makeQualityReportSettings(settings),
        clock,
        logger as unknown as PinoLogger,
    );
    return { repo, query, messenger, clock, logger, useCase };
};

const dept = (raw: string): SalesDepartment => {
    const d = SalesDepartment.fromFieldValue(raw);
    if (d === null) throw new Error('empty department');
    return d;
};

const makeReport = (
    formedAt: Date,
    company: number,
    deps: [string, number][],
): DailyQualityReport =>
    DailyQualityReport.create({
        period: ReportPeriod.forFormation(formedAt),
        projectId: '515',
        company: QualityScore.fromPercent(company),
        companyCalls: 10,
        departments: deps.map(([k, p]) =>
            DepartmentScore.create(dept(k), QualityScore.fromPercent(p), 5),
        ),
    });

describe('SendDailyQualityReportUseCase: основной путь', () => {
    it('считает за период, сохраняет, отправляет и фиксирует sent', async () => {
        const { repo, query, messenger, useCase } = setup();

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'sent' });
        const period = ReportPeriod.forFormation(FORMED_AT);
        expect(query.calls).toEqual([
            { projectId: '515', metricGroupId: '2462', from: period.from, to: period.to },
        ]);
        expect(messenger.sent).toHaveLength(1);
        expect(messenger.sent[0].chatId).toBe(-1001234567890n);
        expect(messenger.sent[0].html).toContain('Оценка качества звонков');
        expect(messenger.sent[0].html).toContain('76,3%');
        const saved = repo.rows.get(DATE);
        expect(saved?.status).toBe('sent');
        expect(saved?.messageId).toBe(100n);
        expect(saved?.sentAt).toEqual(new Date('2026-12-07T06:00:05Z'));
        expect(saved?.departments.map((d) => d.department.key)).toEqual(['10', '12']);
    });

    it('сравнивает с базой того же месяца', async () => {
        const { repo, messenger, useCase } = setup();
        repo.seed(makeReport(new Date('2026-12-06T06:00:00Z'), 74.9, [['10', 78.1]]));

        await useCase.execute({ formedAt: FORMED_AT });

        expect(messenger.sent[0].html).toContain('76,3% (+1,4%)');
        expect(messenger.sent[0].html).toContain('82,2% (+4,1%)');
    });

    it('без базы показывает оценки без изменений', async () => {
        const { messenger, useCase } = setup();
        await useCase.execute({ formedAt: FORMED_AT });
        expect(messenger.sent[0].html).not.toContain('(+');
    });

    it('нет оценённых звонков: ничего не сохраняет и не отправляет, лог warn', async () => {
        const { repo, query, messenger, logger, useCase } = setup();
        query.result = { company: null, departments: [] };

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'no_calls' });
        expect(repo.rows.size).toBe(0);
        expect(messenger.send).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });

    it('повторный вызов за ту же дату после sent: already_handled без второй отправки', async () => {
        const { messenger, useCase } = setup();
        await useCase.execute({ formedAt: FORMED_AT });

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'already_handled' });
        expect(messenger.send).toHaveBeenCalledTimes(1);
    });

    it('повтор после сохранения без отправки использует сохранённый результат', async () => {
        const { repo, query, messenger, useCase } = setup();
        repo.seed(makeReport(FORMED_AT, 55.5, [['10', 55.5]]));

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'sent' });
        expect(query.calls).toHaveLength(0);
        expect(messenger.sent[0].html).toContain('55,5%');
    });
});

describe('SendDailyQualityReportUseCase: настройки и ошибки', () => {
    it.each([
        ['chatId не задан', { chatId: null }],
        ['бот не настроен', { isBotConfigured: false }],
    ])('%s: skipped not_configured, результат сохранён, warn', async (_name, settings) => {
        const { repo, messenger, logger, useCase } = setup(settings);

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'skipped' });
        expect(messenger.send).not.toHaveBeenCalled();
        const saved = repo.rows.get(DATE);
        expect(saved?.status).toBe('skipped');
        expect(saved?.failureReason).toBe('not_configured');
        expect(saved?.company.tenths).toBe(763);
        expect(logger.warn).toHaveBeenCalled();
    });

    it('временная ошибка: резерв снят, RetryLaterDeliveryError с retryAfterMs', async () => {
        const { repo, messenger, useCase } = setup();
        messenger.error = new GroupChatTransientError('429', 7000);

        const error = await useCase.execute({ formedAt: FORMED_AT }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(RetryLaterDeliveryError);
        expect((error as RetryLaterDeliveryError).retryAfterMs).toBe(7000);
        expect(repo.rows.get(DATE)?.status).toBe('pending');
    });

    it('временная ошибка без retryAfterMs: 30 секунд', async () => {
        const { messenger, useCase } = setup();
        messenger.error = new GroupChatTransientError('network');

        const error = await useCase.execute({ formedAt: FORMED_AT }).catch((e: unknown) => e);

        expect((error as RetryLaterDeliveryError).retryAfterMs).toBe(30_000);
    });

    it('после временной ошибки следующая попытка отправляет сохранённый результат', async () => {
        const { messenger, query, useCase } = setup();
        messenger.error = new GroupChatTransientError('network');
        await useCase.execute({ formedAt: FORMED_AT }).catch(() => undefined);
        messenger.error = null;

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'sent' });
        expect(query.calls).toHaveLength(1);
    });

    it.each([
        ['Unavailable', new GroupChatUnavailableError('no chat'), 'chat_unavailable'],
        ['Rejected', new GroupChatRejectedError('bad html'), 'rejected: bad html'],
        ['Permanent', new GroupChatPermanentError('boom'), 'permanent: boom'],
        ['неизвестная', new Error('weird'), 'permanent: weird'],
    ])('%s ошибка: failed с причиной, лог error, без исключения', async (_n, err, reason) => {
        const { repo, messenger, logger, useCase } = setup();
        messenger.error = err;

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'failed' });
        const saved = repo.rows.get(DATE);
        expect(saved?.status).toBe('failed');
        expect(saved?.failureReason).toBe(reason);
        expect(logger.error).toHaveBeenCalled();
    });

    it('резерв занят свежим sending: RetryLaterDeliveryError', async () => {
        const { repo, messenger, clock, useCase } = setup();
        const busy = makeReport(FORMED_AT, 70, [['10', 70]]);
        busy.reserve(new Date(clock.now().getTime() - 10_000));
        repo.seed(busy);

        const error = await useCase.execute({ formedAt: FORMED_AT }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(RetryLaterDeliveryError);
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('не удалось сохранить sent: повторы, затем PermanentDeliveryError без повторной отправки', async () => {
        const { repo, messenger, logger, useCase } = setup();
        // сохранения до отправки в этом сценарии не делаются: save вызывается только после send
        repo.failSaves = 100;

        const error = await useCase.execute({ formedAt: FORMED_AT }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(PermanentDeliveryError);
        expect(messenger.send).toHaveBeenCalledTimes(1);
        expect(repo.saveCalls).toBeGreaterThan(1);
        expect(logger.error).toHaveBeenCalled();
    });

    it('сохранение sent удаётся со второй попытки', async () => {
        const { repo, messenger, useCase } = setup();
        repo.failSaves = 1;

        const result = await useCase.execute({ formedAt: FORMED_AT });

        expect(result).toEqual({ outcome: 'sent' });
        expect(messenger.send).toHaveBeenCalledTimes(1);
        expect(repo.rows.get(DATE)?.status).toBe('sent');
    });
});
