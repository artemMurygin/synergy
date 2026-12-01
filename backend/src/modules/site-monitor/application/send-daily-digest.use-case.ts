import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../shared/outbox/domain/delivery-errors';
import {
    GroupChatMessengerPort,
    GroupChatPermanentError,
    GroupChatRejectedError,
    GroupChatTransientError,
    GroupChatUnavailableError,
} from '../../telegram/contracts/group-chat-messenger';
import { DailyDigest } from '../domain/daily-digest';
import { formatDigest } from '../domain/format-digest';
import { Clock } from '../domain/ports/clock.port';
import { DailyDigestRepositoryPort } from '../domain/ports/daily-digest-repository.port';
import { ReportDate } from '../domain/report-date';
import { SiteMonitorDigestSettings } from './ports/site-monitor-digest-settings.port';
import type { PublishedRunView } from './views/site-monitor-report.views';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';

export type SendDailyDigestOutcome = 'sent' | 'already_handled' | 'skipped' | 'failed';

/** Пауза перед повтором, если Telegram не назвал `retry_after`. */
const DEFAULT_RETRY_AFTER_MS = 30_000;
const TOP_CARDS = 3;
/** Попытки сохранить `sent` после успешной отправки. */
const SAVE_AFTER_SEND_ATTEMPTS = 3;
/** Базовая пауза между попытками сохранения (растёт линейно). */
const SAVE_BACKOFF_MS = 100;

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

@Injectable()
export class SendDailyDigestUseCase {
    constructor(
        private readonly digests: DailyDigestRepositoryPort,
        private readonly reports: SiteMonitorReportQueryPort,
        private readonly messenger: GroupChatMessengerPort,
        private readonly settings: SiteMonitorDigestSettings,
        private readonly clock: Clock,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(SendDailyDigestUseCase.name);
    }

    /**
     * Одна сводка на дату. Временный сбой и свежий резерв другой доставки — `RetryLaterDeliveryError`,
     * постоянный отказ — `PermanentDeliveryError`.
     */
    async execute(input: {
        runId: string;
        date: string;
    }): Promise<{ outcome: SendDailyDigestOutcome }> {
        const date = ReportDate.parse(input.date);
        // В сводке пишем прогон, по которому она собирается: текущий опубликованный прогон даты.
        const published = await this.reports.findPublishedRun(input.date);
        await this.digests.createIfAbsent(date, published?.runId ?? input.runId);
        const now = this.clock.now();
        const staleBefore = new Date(now.getTime() - this.settings.reservationMs);
        const digest = await this.digests.reserve(date, now, staleBefore);
        if (digest === null) return this.explainRefusal(date, now);

        if (this.settings.chatId === null || !this.settings.botConfigured) {
            return this.skip(digest, input.date);
        }
        const html = await this.compose(digest, input.date, published);
        return this.deliver(digest, this.settings.chatId, html);
    }

    private async explainRefusal(
        date: ReportDate,
        now: Date,
    ): Promise<{ outcome: SendDailyDigestOutcome }> {
        const current = await this.digests.find(date);
        if (current?.status !== 'sending') {
            return { outcome: 'already_handled' };
        }
        const reservedAt = current.reservedAt?.getTime() ?? now.getTime();
        const wait = Math.max(reservedAt + this.settings.reservationMs - now.getTime(), 1000);
        throw new RetryLaterDeliveryError('Digest is being sent by another delivery', wait);
    }

    private async skip(
        digest: DailyDigest,
        date: string,
    ): Promise<{ outcome: SendDailyDigestOutcome }> {
        digest.releaseForRetry();
        digest.skip('not_configured');
        await this.digests.save(digest);
        this.logger.warn(
            { date },
            'Site monitor digest skipped: Telegram chat id or bot token is not configured',
        );
        return { outcome: 'skipped' };
    }

    /** Сводка строится по текущему опубликованному прогону даты: прогон из события мог быть вытеснен. */
    private async compose(
        digest: DailyDigest,
        date: string,
        published: PublishedRunView | null,
    ): Promise<string> {
        if (published === null) {
            return this.failPermanently(digest, `Published run for ${date} not found`);
        }
        const runId = published.runId;
        const [overview, cards, reliability] = await Promise.all([
            this.reports.overview(runId),
            this.reports.listCards(runId, { substantive: true }, { page: 1, pageSize: TOP_CARDS }),
            this.reports.reliability(runId),
        ]);
        if (overview === null || reliability === null) {
            return this.failPermanently(digest, `Published run ${runId} not found`);
        }
        const base = this.settings.portalUrl ?? '';
        return formatDigest({
            overview,
            topCards: cards.items.map((card) => ({ title: card.title, summary: card.summary })),
            reliability: {
                notDownloaded: reliability.notDownloaded.length,
                doubtful: reliability.doubtful.length,
            },
            reportUrl: `${base}/site-monitor/${date}`,
        });
    }

    private async deliver(
        digest: DailyDigest,
        chatId: bigint,
        html: string,
    ): Promise<{ outcome: SendDailyDigestOutcome }> {
        let sent: { messageId: bigint };
        try {
            sent = await this.messenger.send({ chatId, html });
        } catch (error) {
            if (error instanceof GroupChatTransientError) {
                digest.releaseForRetry();
                await this.digests.save(digest);
                throw new RetryLaterDeliveryError(
                    error.message,
                    error.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS,
                    error,
                );
            }
            if (error instanceof GroupChatUnavailableError) {
                return this.failPermanently(digest, 'chat_unavailable', error);
            }
            if (error instanceof GroupChatRejectedError) {
                return this.failPermanently(digest, `rejected: ${error.message}`, error);
            }
            if (error instanceof GroupChatPermanentError) {
                return this.failPermanently(digest, `permanent: ${error.message}`, error);
            }
            // Любая неклассифицированная ошибка — тоже постоянная: сводка не должна остаться в `sending`.
            const cause = error instanceof Error ? error : undefined;
            const text = cause?.message ?? 'unknown error';
            return this.failPermanently(digest, `permanent: ${text}`, cause);
        }
        // Сообщение уже ушло: повторно его слать нельзя ни при каких ошибках сохранения.
        const now = this.clock.now();
        const fallback = digest.clone();
        digest.markSent(now, sent.messageId);
        await this.saveAfterSend(digest, fallback, sent.messageId);
        return { outcome: 'sent' };
    }

    /** Повторяет сохранение `sent`; если не вышло — постоянная ошибка, чтобы outbox не слал снова. */
    private async saveAfterSend(
        digest: DailyDigest,
        fallback: DailyDigest,
        messageId: bigint,
    ): Promise<void> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= SAVE_AFTER_SEND_ATTEMPTS; attempt += 1) {
            try {
                await this.digests.save(digest);
                return;
            } catch (error) {
                lastError = error;
                if (attempt < SAVE_AFTER_SEND_ATTEMPTS) {
                    await sleep(SAVE_BACKOFF_MS * attempt);
                }
            }
        }
        const date = digest.date.value;
        const reason = `sent_not_recorded: messageId=${messageId.toString()}`;
        this.logger.error(
            { date, messageId: messageId.toString(), err: lastError },
            'Site monitor digest was sent but its status could not be saved',
        );
        // Лучшее усилие: закрыть сводку доменным переходом, чтобы после истечения резерва её не слали снова.
        try {
            fallback.markSentUnrecorded(digest.sentAt ?? this.clock.now(), messageId);
            await this.digests.save(fallback);
        } catch (error) {
            this.logger.error(
                { date, messageId: messageId.toString(), err: error },
                'Site monitor digest fallback record failed; row stays sending and may be re-sent after the reservation expires',
            );
        }
        throw new PermanentDeliveryError(
            reason,
            lastError instanceof Error ? lastError : undefined,
        );
    }

    private async failPermanently(
        digest: DailyDigest,
        reason: string,
        cause?: Error,
    ): Promise<never> {
        digest.fail(reason);
        await this.digests.save(digest);
        this.logger.error(
            { date: digest.date.value, reason },
            'Site monitor digest was not delivered',
        );
        throw new PermanentDeliveryError(reason, cause);
    }
}
