import { BaseError } from '../../../shared/errors';
import type { ReportDate } from './report-date';

export const DIGEST_STATUSES = ['pending', 'sending', 'sent', 'failed', 'skipped'] as const;
export type DigestStatus = (typeof DIGEST_STATUSES)[number];

const TRANSITIONS: Record<DigestStatus, readonly DigestStatus[]> = {
    pending: ['sending', 'skipped'],
    sending: ['sent', 'pending', 'failed'],
    sent: [],
    failed: [],
    skipped: [],
};

export const DigestStatus = {
    canMove(from: DigestStatus, to: DigestStatus): boolean {
        return TRANSITIONS[from].includes(to);
    },
    isTerminal(status: DigestStatus): boolean {
        return TRANSITIONS[status].length === 0;
    },
};

export class InvalidDigestTransitionError extends BaseError {
    readonly code = 'SITE_MONITOR_INVALID_DIGEST_TRANSITION';

    constructor(from: DigestStatus, action: string) {
        super(`Digest in status ${from} cannot ${action}`);
    }
}

export interface DailyDigestProps {
    date: ReportDate;
    runId: string;
    status: DigestStatus;
    reservedAt: Date | null;
    sentAt: Date | null;
    telegramMessageId: bigint | null;
    failureReason: string | null;
}

/** Сводка дня в Telegram: не больше одной на дату. */
export class DailyDigest {
    private constructor(private readonly props: DailyDigestProps) {}

    static createPending(date: ReportDate, runId: string): DailyDigest {
        return new DailyDigest({
            date,
            runId,
            status: 'pending',
            reservedAt: null,
            sentAt: null,
            telegramMessageId: null,
            failureReason: null,
        });
    }

    static restore(props: DailyDigestProps): DailyDigest {
        return new DailyDigest({ ...props });
    }

    get date(): ReportDate {
        return this.props.date;
    }
    get runId(): string {
        return this.props.runId;
    }
    get status(): DigestStatus {
        return this.props.status;
    }
    get reservedAt(): Date | null {
        return this.props.reservedAt;
    }
    get sentAt(): Date | null {
        return this.props.sentAt;
    }
    get telegramMessageId(): bigint | null {
        return this.props.telegramMessageId;
    }
    get failureReason(): string | null {
        return this.props.failureReason;
    }

    /** Резерв `sending` протух, если взят раньше `staleBefore`. */
    isReservationStale(staleBefore: Date): boolean {
        return (
            this.props.status === 'sending' &&
            this.props.reservedAt !== null &&
            this.props.reservedAt.getTime() < staleBefore.getTime()
        );
    }

    /** pending -> sending; протухший резерв sending можно перехватить. */
    reserve(now: Date, staleBefore: Date): void {
        const takeover = this.isReservationStale(staleBefore);
        if (!takeover && !DigestStatus.canMove(this.props.status, 'sending')) {
            throw new InvalidDigestTransitionError(this.props.status, 'be reserved');
        }
        this.props.status = 'sending';
        this.props.reservedAt = now;
    }

    markSent(now: Date, telegramMessageId: bigint): void {
        this.move('sent', 'be marked sent');
        this.props.sentAt = now;
        this.props.telegramMessageId = telegramMessageId;
    }

    /**
     * Сообщение ушло, но `sent` сохранить не удалось: sending -> failed с отметкой отправки,
     * чтобы протухший резерв не привёл ко второй отправке.
     */
    markSentUnrecorded(now: Date, telegramMessageId: bigint): void {
        this.move('failed', 'be marked sent-unrecorded');
        this.props.sentAt = now;
        this.props.telegramMessageId = telegramMessageId;
        this.props.failureReason = `sent_not_recorded: messageId=${telegramMessageId.toString()}`;
    }

    /** Независимая копия агрегата (для запасного сохранения). */
    clone(): DailyDigest {
        return new DailyDigest({ ...this.props });
    }

    /** Временный сбой: sending -> pending. */
    releaseForRetry(): void {
        this.move('pending', 'be released for retry');
        this.props.reservedAt = null;
    }

    fail(reason: string): void {
        this.move('failed', 'fail');
        this.props.failureReason = reason;
    }

    skip(reason: 'not_configured'): void {
        this.move('skipped', 'be skipped');
        this.props.failureReason = reason;
    }

    private move(to: DigestStatus, action: string): void {
        if (!DigestStatus.canMove(this.props.status, to)) {
            throw new InvalidDigestTransitionError(this.props.status, action);
        }
        this.props.status = to;
    }
}
