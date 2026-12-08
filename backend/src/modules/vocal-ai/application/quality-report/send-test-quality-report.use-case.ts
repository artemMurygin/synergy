import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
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
import { formatQualityReport } from '../../domain/quality-report/format-quality-report';
import { ReportPeriod } from '../../domain/quality-report/report-period';
import { calculateQualityReport } from './calculate-quality-report';
import { QualityReportSettingsPort } from './quality-report-settings.port';

export interface SendTestQualityReportInput {
    /** Дата формирования (YYYY-MM-DD, МСК): отчёт как при запуске в 09:00 этого дня; без даты — на текущий момент. */
    readonly reportDate?: string;
    readonly chatId?: bigint;
    readonly isDryRun: boolean;
}

export type SendTestQualityReportResult =
    | { readonly outcome: 'no_calls'; readonly reportDate: string }
    | {
          readonly outcome: 'dry_run' | 'sent' | 'failed';
          readonly reportDate: string;
          readonly chatId: bigint | null;
          readonly html: string;
          readonly messageId: bigint | null;
          readonly failureReason: string | null;
      };

const FORMATION_TIME_MSK = 'T09:00:00+03:00';

const GROUP_CHAT_ERRORS = [
    GroupChatTransientError,
    GroupChatUnavailableError,
    GroupChatRejectedError,
    GroupChatPermanentError,
];

const isGroupChatError = (
    error: unknown,
): error is
    | GroupChatTransientError
    | GroupChatUnavailableError
    | GroupChatRejectedError
    | GroupChatPermanentError => GROUP_CHAT_ERRORS.some((type) => error instanceof type);

/**
 * Ручная проверка отчёта: считает заново и шлёт в указанный чат, по умолчанию — в группу ежедневного отчёта.
 * Таблицу отчётов не меняет, поэтому не мешает ежедневной отправке и повторяется сколько угодно.
 */
@Injectable()
export class SendTestQualityReportUseCase {
    constructor(
        private readonly reports: DailyQualityReportRepositoryPort,
        private readonly scores: QualityScoreQueryPort,
        private readonly messenger: GroupChatMessengerPort,
        private readonly settings: QualityReportSettingsPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SendTestQualityReportUseCase.name);
    }

    async execute(input: SendTestQualityReportInput): Promise<SendTestQualityReportResult> {
        const formedAt =
            input.reportDate === undefined
                ? this.clock.now()
                : new Date(`${input.reportDate}${FORMATION_TIME_MSK}`);
        const period = ReportPeriod.forFormation(formedAt);
        const report = await calculateQualityReport(this.scores, this.settings.projectId, period);
        if (report === null) return { outcome: 'no_calls', reportDate: period.reportDate };

        const baseline = await this.reports.findBaseline(period.reportMonth, period.reportDate);
        const html = formatQualityReport({
            report,
            comparison: compareWithBaseline(report, baseline),
            belowThresholdPercent: this.settings.belowThresholdPercent,
            stableDeltaPercent: this.settings.stableDeltaPercent,
        });
        const chatId = input.chatId ?? this.settings.chatId;
        const draft = {
            reportDate: period.reportDate,
            chatId,
            html,
            messageId: null,
            failureReason: null,
        };
        if (input.isDryRun) return { ...draft, outcome: 'dry_run' };
        if (chatId === null)
            return { ...draft, outcome: 'failed', failureReason: 'chat_not_configured' };
        if (!this.settings.isBotConfigured) {
            return { ...draft, outcome: 'failed', failureReason: 'bot_not_configured' };
        }
        return this.deliver({ ...draft, chatId });
    }

    private async deliver(draft: {
        reportDate: string;
        chatId: bigint;
        html: string;
        messageId: null;
        failureReason: null;
    }): Promise<SendTestQualityReportResult> {
        const logFields = { date: draft.reportDate, chatId: draft.chatId.toString() };
        try {
            const sent = await this.messenger.send({ chatId: draft.chatId, html: draft.html });
            this.logger.info(
                { ...logFields, messageId: sent.messageId.toString() },
                'Test quality report sent',
            );
            return { ...draft, outcome: 'sent', messageId: sent.messageId };
        } catch (error: unknown) {
            if (!isGroupChatError(error)) throw error;
            this.logger.warn({ ...logFields, err: error }, 'Test quality report was not delivered');
            return {
                ...draft,
                outcome: 'failed',
                failureReason: `${error.code}: ${error.message}`,
            };
        }
    }
}
