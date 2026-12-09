import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../../shared/outbox/domain/delivery-errors';
import type { QualityReportSettingsPort } from '../../../application/quality-report/quality-report-settings.port';
import { RunQualityReportUseCase } from '../../../application/quality-report/run-quality-report.use-case';
import { SendDailyQualityReportUseCase } from '../../../application/quality-report/send-daily-quality-report.use-case';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import {
    FakeGroupChatMessenger,
    FakeQualityScoreQuery,
    FixedClock,
    InMemoryDailyQualityReportRepository,
    makeQualityReportSettings,
} from '../../support/quality-report/in-memory-quality-report-doubles';

const NOW = new Date('2026-12-08T11:00:00Z');
const TODAY = '2026-12-08';

const setup = (
    settings: Partial<QualityReportSettingsPort> = {},
): {
    repo: InMemoryDailyQualityReportRepository;
    query: FakeQualityScoreQuery;
    messenger: FakeGroupChatMessenger;
    daily: SendDailyQualityReportUseCase;
    useCase: RunQualityReportUseCase;
} => {
    const repo = new InMemoryDailyQualityReportRepository();
    const query = new FakeQualityScoreQuery();
    query.result = {
        company: { percent: 51.8, calls: 400 },
        departments: [{ fieldValue: '10', percent: 62.8, calls: 20 }],
    };
    const messenger = new FakeGroupChatMessenger();
    const clock = new FixedClock(NOW);
    const logger = { setContext: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() };
    const resolvedSettings = makeQualityReportSettings(settings);
    const daily = new SendDailyQualityReportUseCase(
        repo,
        query,
        messenger,
        resolvedSettings,
        clock,
        logger as unknown as PinoLogger,
    );
    const useCase = new RunQualityReportUseCase(
        daily,
        repo,
        query,
        resolvedSettings,
        clock,
        logger as unknown as PinoLogger,
    );
    return { repo, query, messenger, daily, useCase };
};

describe('RunQualityReportUseCase: send=false', () => {
    it('без даты сохраняет отчёт на текущий момент как skipped без отправки', async () => {
        const { repo, query, messenger, useCase } = setup();

        const result = await useCase.execute({ send: false });

        expect(result).toEqual({ outcome: 'saved', reportDate: TODAY, status: 'skipped' });
        const period = ReportPeriod.forFormation(NOW);
        expect(query.calls).toEqual([
            { projectId: '515', metricGroupId: '2462', from: period.from, to: period.to },
        ]);
        expect(repo.rows.get(TODAY)?.status).toBe('skipped');
        expect(repo.rows.get(TODAY)?.failureReason).toBe('manual_no_send');
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('сохранённый отчёт становится базой сравнения для следующего дня', async () => {
        const { repo, messenger, daily, useCase } = setup();
        await useCase.execute({ send: false });

        await daily.execute({ formedAt: new Date('2026-12-09T06:00:00Z') });

        expect(messenger.sent).toHaveLength(1);
        expect(messenger.sent[0].html).toContain('51,8% (0,0%)');
        expect(repo.rows.get('2026-12-09')?.status).toBe('sent');
    });

    it('дата — отчёт как при запуске в 09:00 МСК этого дня', async () => {
        const { query, useCase } = setup();

        const result = await useCase.execute({ reportDate: '2026-12-05', send: false });

        expect(result.reportDate).toBe('2026-12-05');
        expect(query.calls[0].to).toEqual(new Date('2026-12-05T06:00:00Z'));
    });

    it('at — сохранить отчёт на заданный момент', async () => {
        const { query, useCase } = setup();

        const result = await useCase.execute({ at: '2026-12-08T15:30:00+03:00', send: false });

        expect(result.reportDate).toBe('2026-12-08');
        expect(query.calls[0].to).toEqual(new Date('2026-12-08T12:30:00Z'));
    });

    it('отчёт за дату уже есть: already_exists, ничего не меняется', async () => {
        const { repo, query, useCase } = setup();
        await useCase.execute({ send: false });
        query.calls.length = 0;

        const result = await useCase.execute({ send: false });

        expect(result).toEqual({ outcome: 'already_exists', reportDate: TODAY, status: 'skipped' });
        expect(query.calls).toHaveLength(0);
        expect(repo.rows.size).toBe(1);
    });

    it('нет оценённых звонков: no_calls, запись не создаётся', async () => {
        const { repo, query, useCase } = setup();
        query.result = { company: null, departments: [] };

        const result = await useCase.execute({ send: false });

        expect(result).toEqual({ outcome: 'no_calls', reportDate: TODAY, status: null });
        expect(repo.rows.size).toBe(0);
    });
});

describe('RunQualityReportUseCase: send=true', () => {
    it('отправляет как ежедневный запуск: sent и статус записи', async () => {
        const { messenger, useCase } = setup();

        const result = await useCase.execute({ send: true });

        expect(result).toEqual({ outcome: 'sent', reportDate: TODAY, status: 'sent' });
        expect(messenger.sent).toHaveLength(1);
    });

    it('повторно за ту же дату: already_handled без второго сообщения', async () => {
        const { messenger, useCase } = setup();
        await useCase.execute({ send: true });

        const result = await useCase.execute({ send: true });

        expect(result).toEqual({ outcome: 'already_handled', reportDate: TODAY, status: 'sent' });
        expect(messenger.send).toHaveBeenCalledTimes(1);
    });

    it('после send=false отправка за ту же дату не происходит', async () => {
        const { messenger, useCase } = setup();
        await useCase.execute({ send: false });

        const result = await useCase.execute({ send: true });

        expect(result).toMatchObject({ outcome: 'already_handled', status: 'skipped' });
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('чат не задан: skipped', async () => {
        const { useCase } = setup({ chatId: null });

        const result = await useCase.execute({ send: true });

        expect(result).toEqual({ outcome: 'skipped', reportDate: TODAY, status: 'skipped' });
    });

    it('временный сбой Telegram: retry_later вместо исключения', async () => {
        const { useCase, daily } = setup();
        vi.spyOn(daily, 'execute').mockRejectedValueOnce(
            new RetryLaterDeliveryError('telegram 429', 30_000),
        );

        const result = await useCase.execute({ send: true });

        expect(result).toMatchObject({ outcome: 'retry_later', reportDate: TODAY });
    });

    it('постоянный сбой после отправки: failed вместо исключения', async () => {
        const { useCase, daily } = setup();
        vi.spyOn(daily, 'execute').mockRejectedValueOnce(
            new PermanentDeliveryError('sent_not_recorded'),
        );

        const result = await useCase.execute({ send: true });

        expect(result).toMatchObject({ outcome: 'failed', reportDate: TODAY });
    });
});
