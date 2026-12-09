import { InvalidScreeningTransitionError, ScreeningAlreadyFinishedError } from './errors';
import { ScreeningCounters, type ScreeningCountersInput } from './screening-counters';
import { type FailedCode, ScreeningOutcome } from './screening-outcome';
import { type ScreeningPlan } from './screening-plan';
import { isFinalStatus, type ScreeningStatus } from './screening-status';
import { SearchCursor } from './search-cursor';

export interface ScreeningCreateInput {
    id: string;
    number: number;
    ownerId: string;
    sessionId: string;
    plan: ScreeningPlan;
    now: Date;
}

export interface ScreeningProps {
    id: string;
    number: number;
    ownerId: string;
    sessionId: string;
    plan: ScreeningPlan;
    status: ScreeningStatus;
    outcome: ScreeningOutcome | null;
    counters: ScreeningCounters;
    cursor: SearchCursor;
    cancelRequested: boolean;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
}

export interface PageResult extends ScreeningCountersInput {
    pageWasEmpty: boolean;
}

export type EvaluationResult = Omit<ScreeningCountersInput, 'written'>;

/** Корень агрегата: задача отбора, её жизненный цикл и прогресс. */
export class Screening {
    private constructor(private props: ScreeningProps) {}

    static create(input: ScreeningCreateInput): Screening {
        return new Screening({
            id: input.id,
            number: input.number,
            ownerId: input.ownerId,
            sessionId: input.sessionId,
            plan: input.plan,
            status: 'queued',
            outcome: null,
            counters: ScreeningCounters.zero(),
            cursor: SearchCursor.start(),
            cancelRequested: false,
            createdAt: input.now,
            startedAt: null,
            finishedAt: null,
        });
    }

    static restore(props: ScreeningProps): Screening {
        return new Screening({ ...props });
    }

    get id(): string {
        return this.props.id;
    }
    get number(): number {
        return this.props.number;
    }
    get ownerId(): string {
        return this.props.ownerId;
    }
    get sessionId(): string {
        return this.props.sessionId;
    }
    get plan(): ScreeningPlan {
        return this.props.plan;
    }
    get status(): ScreeningStatus {
        return this.props.status;
    }
    get outcome(): ScreeningOutcome | null {
        return this.props.outcome;
    }
    get counters(): ScreeningCounters {
        return this.props.counters;
    }
    get cursor(): SearchCursor {
        return this.props.cursor;
    }
    get cancelRequested(): boolean {
        return this.props.cancelRequested;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get startedAt(): Date | null {
        return this.props.startedAt;
    }
    get finishedAt(): Date | null {
        return this.props.finishedAt;
    }
    get isFinished(): boolean {
        return isFinalStatus(this.props.status);
    }

    /** queued -> running; для running идемпотентно. */
    start(now: Date): void {
        this.ensureNotFinished();
        if (this.props.status === 'running') return;
        this.props = { ...this.props, status: 'running', startedAt: now };
    }

    recordEvaluation(evaluation: EvaluationResult): void {
        this.props = { ...this.props, counters: this.countersAfter({ ...evaluation, written: 0 }) };
    }

    recordPage(page: PageResult): void {
        this.props = {
            ...this.props,
            counters: this.countersAfter(page),
            cursor: this.props.cursor.advance(page.pageWasEmpty),
        };
    }

    private countersAfter(delta: ScreeningCountersInput): ScreeningCounters {
        this.ensureNotFinished();
        if (this.props.status !== 'running') {
            throw new InvalidScreeningTransitionError(
                `Задача №${String(this.number)} не запущена: страницы записывать нельзя`,
            );
        }
        const counters = this.props.counters.add(delta);
        if (counters.written > this.plan.target || counters.viewed > this.plan.maxViewed) {
            throw new InvalidScreeningTransitionError(
                'Страница выходит за target или maxViewed плана',
            );
        }
        return counters;
    }

    /** Порядок: отмена, target_reached, limit_reached, exhausted. */
    nextAfterPage(): 'continue' | ScreeningOutcome {
        if (this.props.cancelRequested) return ScreeningOutcome.cancelled();
        if (this.remainingToWrite <= 0) return ScreeningOutcome.completed('target_reached');
        if (this.remainingToView <= 0) return ScreeningOutcome.completed('limit_reached');
        if (this.props.cursor.isExhausted) return ScreeningOutcome.completed('exhausted');
        return 'continue';
    }

    get remainingToWrite(): number {
        return this.plan.target - this.props.counters.written;
    }

    get remainingToView(): number {
        return this.plan.maxViewed - this.props.counters.viewed;
    }

    requestCancel(now: Date): 'cancelled_now' | 'after_step' {
        this.ensureNotFinished();
        if (this.props.status === 'queued') {
            this.finalize(ScreeningOutcome.cancelled(), now);
            return 'cancelled_now';
        }
        this.props = { ...this.props, cancelRequested: true };
        return 'after_step';
    }

    finish(outcome: ScreeningOutcome, now: Date): void {
        this.ensureNotFinished();
        if (outcome.kind === 'completed' && this.props.status !== 'running') {
            throw new InvalidScreeningTransitionError(
                `Задача №${String(this.number)} не запущена: завершить успешно нельзя`,
            );
        }
        this.finalize(outcome, now);
    }

    fail(code: FailedCode, now: Date): void {
        this.finish(ScreeningOutcome.failed(code), now);
    }

    private finalize(outcome: ScreeningOutcome, now: Date): void {
        this.props = {
            ...this.props,
            status: outcome.kind,
            outcome,
            finishedAt: now,
        };
    }

    private ensureNotFinished(): void {
        if (this.isFinished) throw new ScreeningAlreadyFinishedError(this.props.number);
    }
}
