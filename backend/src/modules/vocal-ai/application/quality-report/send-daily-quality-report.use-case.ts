import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../telegram/contracts/group-chat-messenger';
import { ClockPort } from '../../domain/ports/clock.port';
import { DailyQualityReportRepositoryPort } from '../../domain/ports/daily-quality-report-repository.port';
import { QualityScoreQueryPort } from '../../domain/ports/quality-score-query.port';
import { compareWithBaseline } from '../../domain/quality-report/compare-with-baseline';
import { DailyQualityReport } from '../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../domain/quality-report/department-score';
import { formatQualityReport } from '../../domain/quality-report/format-quality-report';
import { QualityScore } from '../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../domain/quality-report/report-period';
import { SalesDepartment } from '../../domain/quality-report/sales-department';
import { QualityReportSettingsPort } from './quality-report-settings.port';

export type SendDailyQualityReportOutcome =
    'sent' | 'already_handled' | 'skipped' | 'no_calls' | 'failed';

/** Пауза перед повтором, если Telegram не назвал `retry_after`. */
const DEFAULT_RETRY_AFTER_MS = 30_000;
/** Попытки сохранить `sent` после успешной отправки. */
const SAVE_AFTER_SEND_ATTEMPTS = 3;
/** Базовая пауза между попытками сохранения (растёт линейно). */
const SAVE_BACKOFF_MS = 100;

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

@Injectable()
export class SendDailyQualityReportUseCase {
    constructor(
        private readonly reports: DailyQualityReportRepositoryPort,
        private readonly scores: QualityScoreQueryPort,
        private readonly messenger: GroupChatMessengerPort,
        private readonly settings: QualityReportSettingsPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SendDailyQualityReportUseCase.name);
    }

    /**
     * Один отчёт на дату формирования. Временный сбой и свежий резерв другой доставки —
     * `RetryLaterDeliveryError`; постоянный отказ Telegram фиксируется статусом `failed`.
     */
    async execute(input: { formedAt: Date }): Promise<{ outcome: SendDailyQualityReportOutcome }> {
        const period = ReportPeriod.forFormation(input.formedAt);
        const stored = await this.loadOrCalculate(period);
        if (stored === null) return { outcome: 'no_calls' };

        const now = this.clock.now();
        const staleBefore = new Date(now.getTime() - this.settings.reservationMs);
        const report = await this.reports.reserve(period.reportDate, now, staleBefore);
        if (report === null) return this.explainRefusal(period, now);

        if (this.settings.chatId === null || !this.settings.isBotConfigured) {
            return this.skip(report, period.reportDate);
        }

        const baseline = await this.reports.findBaseline(period.reportMonth, period.reportDate);
        const html = formatQualityReport({
            report,
            comparison: compareWithBaseline(report, baseline),
            belowThresholdPercent: this.settings.belowThresholdPercent,
            stableDeltaPercent: this.settings.stableDeltaPercent,
        });
        return this.deliver(report, this.settings.chatId, html);
    }

    /** Сохранённый результат за дату, иначе расчёт и сохранение; null — нет оценённых звонков. */
    private async loadOrCalculate(period: ReportPeriod): Promise<DailyQualityReport | null> {
        const existing = await this.reports.find(period.reportDate);
        if (existing !== null) return existing;

        const { projectId } = this.settings;
        const scores = await this.scores.scoresForPeriod(projectId, period.from, period.to);
        if (scores.company === null) {
            this.logger.warn(
                { date: period.reportDate, projectId },
                'Quality report not formed: no scored calls for the period',
            );
            return null;
        }
        const departments: DepartmentScore[] = [];
        for (const d of scores.departments) {
            const department = SalesDepartment.fromFieldValue(d.fieldValue);
            if (department === null) continue;
            departments.push(
                DepartmentScore.create(department, QualityScore.fromPercent(d.percent), d.calls),
            );
        }
        const report = DailyQualityReport.create({
            period,
            projectId,
            company: QualityScore.fromPercent(scores.company.percent),
            companyCalls: scores.company.calls,
            departments,
        });
        return this.reports.createIfAbsent(report);
    }

    private async explainRefusal(
        period: ReportPeriod,
        now: Date,
    ): Promise<{ outcome: SendDailyQualityReportOutcome }> {
        const current = await this.reports.find(period.reportDate);
        if (current?.status !== 'sending') return { outcome: 'already_handled' };
        const reservedAt = current.reservedAt?.getTime() ?? now.getTime();
        const wait = Math.max(reservedAt + this.settings.reservationMs - now.getTime(), 1000);
        throw new RetryLaterDeliveryError('Quality report is being sent by another delivery', wait);
    }

    private async skip(
        report: DailyQualityReport,
        date: string,
    ): Promise<{ outcome: SendDailyQualityReportOutcome }> {
        report.releaseForRetry();
        report.skip('not_configured');
        await this.reports.save(report);
        this.logger.warn(
            { date },
            'Quality report skipped: Telegram chat id or bot token is not configured',
        );
        return { outcome: 'skipped' };
    }

    private async deliver(
        report: DailyQualityReport,
        chatId: bigint,
        html: string,
    ): Promise<{ outcome: SendDailyQualityReportOutcome }> {
        let sent: { messageId: bigint };
        try {
            sent = await this.messenger.send({ chatId, html });
        } catch (error) {
            if (error instanceof GroupChatTransientError) {
                report.releaseForRetry();
                await this.reports.save(report);
                throw new RetryLaterDeliveryError(
                    error.message,
                    error.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS,
                    error,
                );
            }
            if (error instanceof GroupChatUnavailableError) {
                return this.fail(report, 'chat_unavailable', error);
            }
            if (error instanceof GroupChatRejectedError) {
                return this.fail(report, `rejected: ${error.message}`, error);
            }
            if (error instanceof GroupChatPermanentError) {
                return this.fail(report, `permanent: ${error.message}`, error);
            }
            const cause = error instanceof Error ? error : undefined;
            return this.fail(report, `permanent: ${cause?.message ?? 'unknown error'}`, cause);
        }
        // Сообщение уже ушло: повторно его слать нельзя ни при каких ошибках сохранения.
        report.markSent(this.clock.now(), sent.messageId);
        await this.saveAfterSend(report, sent.messageId);
        return { outcome: 'sent' };
    }

    private async saveAfterSend(report: DailyQualityReport, messageId: bigint): Promise<void> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= SAVE_AFTER_SEND_ATTEMPTS; attempt += 1) {
            try {
                await this.reports.save(report);
                return;
            } catch (error) {
                lastError = error;
                if (attempt < SAVE_AFTER_SEND_ATTEMPTS) await sleep(SAVE_BACKOFF_MS * attempt);
            }
        }
        const reason = `sent_not_recorded: messageId=${messageId.toString()}`;
        this.logger.error(
            {
                date: report.period.reportDate,
                messageId: messageId.toString(),
                err: lastError,
            },
            'Quality report was sent but its status could not be saved',
        );
        throw new PermanentDeliveryError(
            reason,
            lastError instanceof Error ? lastError : undefined,
        );
    }

    private async fail(
        report: DailyQualityReport,
        reason: string,
        cause?: Error,
    ): Promise<{ outcome: SendDailyQualityReportOutcome }> {
        report.fail(reason);
        await this.reports.save(report);
        this.logger.error(
            { date: report.period.reportDate, reason, err: cause },
            'Quality report was not delivered',
        );
        return { outcome: 'failed' };
    }
}
