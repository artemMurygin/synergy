import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../shared/outbox/domain/delivery-errors';
import { ClockPort } from '../../domain/ports/clock.port';
import { DailyQualityReportRepositoryPort } from '../../domain/ports/daily-quality-report-repository.port';
import { QualityScoreQueryPort } from '../../domain/ports/quality-score-query.port';
import type { QualityReportStatus } from '../../domain/quality-report/daily-quality-report';
import { ReportPeriod } from '../../domain/quality-report/report-period';
import { calculateQualityReport, formationMoment } from './calculate-quality-report';
import { QualityReportSettingsPort } from './quality-report-settings.port';
import {
    SendDailyQualityReportUseCase,
    type SendDailyQualityReportOutcome,
} from './send-daily-quality-report.use-case';

export interface RunQualityReportInput {
    /** Дата формирования (YYYY-MM-DD, МСК): как cron в 09:00 этого дня; без даты — текущий момент. */
    readonly reportDate?: string;
    /** Момент формирования (ISO с часовым поясом); важнее `reportDate`. */
    readonly at?: string;
    /** false — только посчитать и сохранить (база сравнения), true — как ежедневный запуск. */
    readonly send: boolean;
}

export type RunQualityReportOutcome =
    SendDailyQualityReportOutcome | 'saved' | 'already_exists' | 'retry_later';

export interface RunQualityReportResult {
    readonly outcome: RunQualityReportOutcome;
    readonly reportDate: string;
    /** Статус записи за дату после запуска; null — записи нет. */
    readonly status: QualityReportStatus | null;
}

/** Причина `skipped` у отчёта, сохранённого вручную без отправки. */
const MANUAL_NO_SEND = 'manual_no_send';

/**
 * Ручной запуск ежедневного отчёта за дату: `send=true` — тот же путь, что у cron (одно сообщение на дату);
 * `send=false` — сохранить результат без отправки (`skipped`, `manual_no_send`), чтобы он стал базой сравнения.
 */
@Injectable()
export class RunQualityReportUseCase {
    constructor(
        private readonly daily: SendDailyQualityReportUseCase,
        private readonly reports: DailyQualityReportRepositoryPort,
        private readonly scores: QualityScoreQueryPort,
        private readonly settings: QualityReportSettingsPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(RunQualityReportUseCase.name);
    }

    async execute(input: RunQualityReportInput): Promise<RunQualityReportResult> {
        const formedAt = formationMoment(input, this.clock.now());
        const period = ReportPeriod.forFormation(formedAt);
        const result = input.send
            ? await this.send(formedAt, period.reportDate)
            : await this.save(period);
        this.logger.info(
            { date: result.reportDate, outcome: result.outcome, isSend: input.send },
            'Quality report run manually',
        );
        return result;
    }

    private async send(formedAt: Date, reportDate: string): Promise<RunQualityReportResult> {
        let outcome: RunQualityReportOutcome;
        try {
            outcome = (await this.daily.execute({ formedAt })).outcome;
        } catch (error: unknown) {
            if (error instanceof RetryLaterDeliveryError) outcome = 'retry_later';
            else if (error instanceof PermanentDeliveryError) outcome = 'failed';
            else throw error;
        }
        return { outcome, reportDate, status: await this.statusOf(reportDate) };
    }

    private async save(period: ReportPeriod): Promise<RunQualityReportResult> {
        const reportDate = period.reportDate;
        const existing = await this.reports.find(reportDate);
        if (existing !== null) {
            return { outcome: 'already_exists', reportDate, status: existing.status };
        }
        const report = await calculateQualityReport(this.scores, this.settings, period);
        if (report === null) return { outcome: 'no_calls', reportDate, status: null };

        const stored = await this.reports.createIfAbsent(report);
        if (stored.status !== 'pending') {
            return { outcome: 'already_exists', reportDate, status: stored.status };
        }
        stored.skip(MANUAL_NO_SEND);
        await this.reports.save(stored);
        return { outcome: 'saved', reportDate, status: stored.status };
    }

    private async statusOf(reportDate: string): Promise<QualityReportStatus | null> {
        return (await this.reports.find(reportDate))?.status ?? null;
    }
}
