import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import {
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../../telegram/contracts/group-chat-messenger';
import type { QualityReportSettingsPort } from '../../../application/quality-report/quality-report-settings.port';
import { SendTestQualityReportUseCase } from '../../../application/quality-report/send-test-quality-report.use-case';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import {
    FakeGroupChatMessenger,
    FakeQualityScoreQuery,
    FixedClock,
    InMemoryDailyQualityReportRepository,
    makeQualityReportSettings,
} from '../../support/quality-report/in-memory-quality-report-doubles';

const NOW = new Date('2026-12-08T10:30:00Z');

const setup = (
    settings: Partial<QualityReportSettingsPort> = {},
): {
    repo: InMemoryDailyQualityReportRepository;
    query: FakeQualityScoreQuery;
    messenger: FakeGroupChatMessenger;
    useCase: SendTestQualityReportUseCase;
} => {
    const repo = new InMemoryDailyQualityReportRepository();
    const query = new FakeQualityScoreQuery();
    query.result = {
        company: { percent: 76.3, calls: 40 },
        departments: [{ fieldValue: '10', percent: 82.2, calls: 20 }],
    };
    const messenger = new FakeGroupChatMessenger();
    const logger = { setContext: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() };
    const useCase = new SendTestQualityReportUseCase(
        repo,
        query,
        messenger,
        makeQualityReportSettings(settings),
        new FixedClock(NOW),
        logger as unknown as PinoLogger,
    );
    return { repo, query, messenger, useCase };
};

describe('SendTestQualityReportUseCase', () => {
    it('без даты и чата считает на текущий момент и шлёт в группу ежедневного отчёта, таблицу отчётов не трогает', async () => {
        const { repo, query, messenger, useCase } = setup();

        const result = await useCase.execute({ isDryRun: false });

        expect(result).toMatchObject({
            outcome: 'sent',
            reportDate: '2026-12-08',
            chatId: -1001234567890n,
            messageId: 100n,
            failureReason: null,
        });
        const period = ReportPeriod.forFormation(NOW);
        expect(query.calls).toEqual([
            { projectId: '515', metricGroupId: '2462', from: period.from, to: period.to },
        ]);
        expect(messenger.sent).toEqual([
            { chatId: -1001234567890n, html: expect.stringContaining('76,3%') as string },
        ]);
        expect(repo.rows.size).toBe(0);
    });

    it('дата — отчёт как при запуске в 09:00 МСК этого дня', async () => {
        const { query, useCase } = setup();

        const result = await useCase.execute({ reportDate: '2026-12-05', isDryRun: true });

        expect(result.reportDate).toBe('2026-12-05');
        expect(query.calls[0].to).toEqual(new Date('2026-12-05T06:00:00Z'));
    });

    it('at — отчёт на заданный момент: период с 1-го числа по этот момент', async () => {
        const { query, useCase } = setup();

        const result = await useCase.execute({ at: '2026-12-10T00:00:00+03:00', isDryRun: true });

        expect(result.reportDate).toBe('2026-12-10');
        expect(query.calls[0].from).toEqual(new Date('2026-11-30T21:00:00Z'));
        expect(query.calls[0].to).toEqual(new Date('2026-12-09T21:00:00Z'));
    });

    it('явный chatId важнее группы из конфига', async () => {
        const { messenger, useCase } = setup();

        await useCase.execute({ chatId: -777n, isDryRun: false });

        expect(messenger.sent[0].chatId).toBe(-777n);
    });

    it('повторные отправки за одну дату уходят каждый раз', async () => {
        const { messenger, useCase } = setup();

        await useCase.execute({ isDryRun: false });
        await useCase.execute({ isDryRun: false });

        expect(messenger.send).toHaveBeenCalledTimes(2);
    });

    it('сравнивает с сохранённым отчётом того же месяца', async () => {
        const { repo, messenger, useCase } = setup();
        repo.seed(
            DailyQualityReport.create({
                period: ReportPeriod.forFormation(new Date('2026-12-07T06:00:00Z')),
                projectId: '515',
                company: QualityScore.fromPercent(74.9),
                companyCalls: 10,
                departments: [],
            }),
        );

        await useCase.execute({ isDryRun: false });

        expect(messenger.sent[0].html).toContain('76,3% (+1,4%)');
    });

    it('dryRun возвращает HTML и ничего не отправляет', async () => {
        const { messenger, useCase } = setup();

        const result = await useCase.execute({ isDryRun: true });

        expect(result).toMatchObject({
            outcome: 'dry_run',
            chatId: -1001234567890n,
            messageId: null,
        });
        expect(result.outcome !== 'no_calls' && result.html).toContain('Оценка качества звонков');
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('нет оценённых звонков: no_calls', async () => {
        const { query, messenger, useCase } = setup();
        query.result = { company: null, departments: [] };

        const result = await useCase.execute({ isDryRun: false });

        expect(result).toEqual({ outcome: 'no_calls', reportDate: '2026-12-08' });
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('чат не задан ни в запросе, ни в конфиге: failed chat_not_configured', async () => {
        const { messenger, useCase } = setup({ chatId: null });

        const result = await useCase.execute({ isDryRun: false });

        expect(result).toMatchObject({ outcome: 'failed', failureReason: 'chat_not_configured' });
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it('нет токена бота: failed bot_not_configured', async () => {
        const { messenger, useCase } = setup({ isBotConfigured: false });

        const result = await useCase.execute({ isDryRun: false });

        expect(result).toMatchObject({ outcome: 'failed', failureReason: 'bot_not_configured' });
        expect(messenger.send).not.toHaveBeenCalled();
    });

    it.each([
        new GroupChatUnavailableError('bot is not a member'),
        new GroupChatTransientError('timeout'),
    ])('ошибка Telegram возвращается причиной, без повторов', async (error) => {
        const { messenger, useCase } = setup();
        messenger.error = error;

        const result = await useCase.execute({ isDryRun: false });

        expect(result).toMatchObject({
            outcome: 'failed',
            failureReason: `${error.code}: ${error.message}`,
        });
        expect(messenger.send).toHaveBeenCalledTimes(1);
    });

    it('прочие ошибки пробрасываются', async () => {
        const { messenger, useCase } = setup();
        messenger.error = new Error('boom');

        await expect(useCase.execute({ isDryRun: false })).rejects.toThrow('boom');
    });
});
