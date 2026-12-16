import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PermanentDeliveryError } from '../../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../../telegram/contracts/group-chat-messenger';
import { TelegramRecipientLookupPort } from '../../../telegram/contracts/telegram-recipient-lookup';
import { ClockPort } from '../../domain/ports/clock.port';
import { ORG_STRUCTURE_PORT, type OrgStructurePort } from '../../domain/ports/org-structure.port';
import { PersonalReportRepositoryPort } from '../../domain/ports/personal-report-repository.port';
import type { PersonalQualityReport } from '../../domain/personal-report/personal-quality-report';
import { resolveReadiness } from '../../domain/personal-report/recipient-readiness';
import { PersonalReportSettingsPort } from './personal-report-settings.port';

export type DeliverPersonalReportOutcome =
    'sent' | 'already_handled' | 'skipped' | 'failed' | { readonly retryAfterMs: number };

export interface DeliverPersonalReportInput {
    readonly reportDate: string;
    readonly departmentId: string;
    readonly now: Date;
}

/** Пауза перед повтором, если Telegram не назвал `retry_after`. */
const DEFAULT_RETRY_AFTER_MS = 30_000;
/** Попытки сохранить прогресс после успешной отправки части. */
const SAVE_AFTER_SEND_ATTEMPTS = 3;
/** Базовая пауза между попытками сохранения (растёт линейно). */
const SAVE_BACKOFF_MS = 100;

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

/** Доставка сохранённого личного отчёта руководителю по частям, не больше одного раза (design D9). */
@Injectable()
export class DeliverPersonalReportUseCase {
    constructor(
        private readonly reports: PersonalReportRepositoryPort,
        @Inject(ORG_STRUCTURE_PORT) private readonly org: OrgStructurePort,
        private readonly telegram: TelegramRecipientLookupPort,
        private readonly messenger: GroupChatMessengerPort,
        private readonly settings: PersonalReportSettingsPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(DeliverPersonalReportUseCase.name);
    }

    async execute(input: DeliverPersonalReportInput): Promise<DeliverPersonalReportOutcome> {
        const { reportDate, departmentId, now } = input;
        const staleBefore = new Date(now.getTime() - this.settings.reservationMs);
        const report = await this.reports.reserve(reportDate, departmentId, now, staleBefore);
        if (report === null) return this.explainRefusal(input);

        const snapshot = await this.org.snapshot();
        const head = snapshot.findEmployee(report.headUserId);
        const link = await this.telegram.findByUserId(report.headUserId);
        const readiness = resolveReadiness({
            isBotConfigured: this.settings.isBotConfigured,
            head,
            link,
        });
        if (readiness !== 'ok' || link === null) {
            return this.skip(report, readiness === 'ok' ? 'not_linked' : readiness);
        }
        return this.deliver(report, link.chatId);
    }

    private async explainRefusal(
        input: DeliverPersonalReportInput,
    ): Promise<DeliverPersonalReportOutcome> {
        const current = await this.reports.find(input.reportDate, input.departmentId);
        if (current?.status !== 'sending') return 'already_handled';
        const reservedAt = current.reservedAt?.getTime() ?? input.now.getTime();
        const wait = Math.max(reservedAt + this.settings.reservationMs - input.now.getTime(), 1000);
        return { retryAfterMs: wait };
    }

    private async skip(
        report: PersonalQualityReport,
        reason: string,
    ): Promise<DeliverPersonalReportOutcome> {
        report.releaseForRetry();
        report.skip(reason);
        await this.reports.save(report);
        this.logger.warn(
            { date: report.reportDate, departmentId: report.department.id, reason },
            'Personal report skipped: recipient is not ready',
        );
        return 'skipped';
    }

    private async deliver(
        report: PersonalQualityReport,
        chatId: bigint,
    ): Promise<DeliverPersonalReportOutcome> {
        while (report.sentParts < report.parts.length) {
            const html = report.parts[report.sentParts];
            let messageId: bigint;
            try {
                ({ messageId } = await this.messenger.send({ chatId, html }));
            } catch (error) {
                return this.handleSendError(report, error);
            }
            // Часть уже ушла: повторно слать её нельзя ни при каких ошибках сохранения.
            report.markPartSent(messageId);
            if (report.sentParts === report.parts.length) report.markSent(this.clock.now());
            await this.saveAfterSend(report, messageId);
        }
        if (report.status === 'sending') {
            report.markSent(this.clock.now());
            await this.saveAfterSend(report, report.messageIds.at(-1) ?? 0n);
        }
        return 'sent';
    }

    private async handleSendError(
        report: PersonalQualityReport,
        error: unknown,
    ): Promise<DeliverPersonalReportOutcome> {
        if (error instanceof GroupChatTransientError) {
            report.releaseForRetry();
            await this.reports.save(report);
            return { retryAfterMs: error.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS };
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

    private async saveAfterSend(report: PersonalQualityReport, messageId: bigint): Promise<void> {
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
                date: report.reportDate,
                departmentId: report.department.id,
                messageId: messageId.toString(),
                err: lastError,
            },
            'Personal report part was sent but its progress could not be saved',
        );
        throw new PermanentDeliveryError(
            reason,
            lastError instanceof Error ? lastError : undefined,
        );
    }

    private async fail(
        report: PersonalQualityReport,
        reason: string,
        cause?: Error,
    ): Promise<DeliverPersonalReportOutcome> {
        report.markFailed(reason);
        await this.reports.save(report);
        this.logger.error(
            { date: report.reportDate, departmentId: report.department.id, reason, err: cause },
            'Personal report was not delivered',
        );
        return 'failed';
    }
}
