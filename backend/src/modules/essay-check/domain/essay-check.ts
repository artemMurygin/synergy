import { EssayCheckInvalidTransitionError } from './errors';
import type { EssayCheckResult } from './essay-check-result';
import type { EssaySource } from './essay-source';
import type { EssayText } from './essay-text';
import type { EssayTopic } from './essay-topic';

export type EssayCheckStatus = 'queued' | 'processing' | 'done' | 'failed';

export interface EssayCheckProps {
    readonly id: string;
    readonly status: EssayCheckStatus;
    readonly topic: EssayTopic;
    readonly essay: EssayText;
    readonly source: EssaySource;
    readonly result: EssayCheckResult | null;
    readonly errorCode: string | null;
    readonly createdAt: Date;
    readonly startedAt: Date | null;
    readonly completedAt: Date | null;
    readonly expiresAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Aggregate: queued -> processing -> done|failed, queued -> failed. `result` only when done, `errorCode` only when failed. */
export class EssayCheck {
    private props: EssayCheckProps;

    private constructor(props: EssayCheckProps) {
        this.props = props;
    }

    static create(input: {
        id: string;
        topic: EssayTopic;
        essay: EssayText;
        source: EssaySource;
        now: Date;
        retentionDays: number;
    }): EssayCheck {
        return new EssayCheck({
            id: input.id,
            status: 'queued',
            topic: input.topic,
            essay: input.essay,
            source: input.source,
            result: null,
            errorCode: null,
            createdAt: input.now,
            startedAt: null,
            completedAt: null,
            expiresAt: new Date(input.now.getTime() + input.retentionDays * DAY_MS),
        });
    }

    /** Rebuilds the aggregate from persistence. */
    static restore(props: EssayCheckProps): EssayCheck {
        return new EssayCheck({ ...props });
    }

    get id(): string {
        return this.props.id;
    }
    get status(): EssayCheckStatus {
        return this.props.status;
    }
    get topic(): EssayTopic {
        return this.props.topic;
    }
    get essay(): EssayText {
        return this.props.essay;
    }
    get source(): EssaySource {
        return this.props.source;
    }
    get result(): EssayCheckResult | null {
        return this.props.result;
    }
    get errorCode(): string | null {
        return this.props.errorCode;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get startedAt(): Date | null {
        return this.props.startedAt;
    }
    get completedAt(): Date | null {
        return this.props.completedAt;
    }
    get expiresAt(): Date {
        return this.props.expiresAt;
    }

    start(now: Date): void {
        this.assertFrom(['queued'], 'processing');
        this.props = { ...this.props, status: 'processing', startedAt: now };
    }

    complete(result: EssayCheckResult, now: Date): void {
        this.assertFrom(['processing'], 'done');
        this.props = { ...this.props, status: 'done', result, errorCode: null, completedAt: now };
    }

    fail(errorCode: string, now: Date): void {
        this.assertFrom(['queued', 'processing'], 'failed');
        this.props = { ...this.props, status: 'failed', result: null, errorCode, completedAt: now };
    }

    /** queued/processing for longer than `staleMinutes` since processing started (queued: since creation). */
    isStale(now: Date, staleMinutes: number): boolean {
        if (this.props.status !== 'queued' && this.props.status !== 'processing') return false;
        const since = this.props.startedAt ?? this.props.createdAt;
        return now.getTime() - since.getTime() > staleMinutes * 60_000;
    }

    private assertFrom(allowed: readonly EssayCheckStatus[], to: EssayCheckStatus): void {
        if (!allowed.includes(this.props.status)) {
            throw new EssayCheckInvalidTransitionError(this.props.status, to);
        }
    }
}
