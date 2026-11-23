import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallMetricScoreProps {
    callId: number;
    metricId: string;
    metricGroupId: string | null;
    scoreValue: number;
    maxScore: number;
    isSumScore: boolean;
    reason: string | null;
    recommendations: string | null;
    isException: boolean;
    /** Идентификаторы реплик транскрипции, на которые ссылается оценка. */
    citations: readonly number[];
    editedBy: string | null;
    editedAt: Date | null;
}

/** Снимок оценки звонка по метрике. Название метрики живёт в справочнике. */
export class CallMetricScore extends ValueObject<CallMetricScoreProps> {
    constructor(props: CallMetricScoreProps) {
        super({
            ...props,
            citations: [...props.citations],
            editedAt: props.editedAt === null ? null : new Date(props.editedAt),
        });
        Object.freeze(this);
    }

    get callId(): number {
        return this.props.callId;
    }

    get metricId(): string {
        return this.props.metricId;
    }

    get metricGroupId(): string | null {
        return this.props.metricGroupId;
    }

    get scoreValue(): number {
        return this.props.scoreValue;
    }

    get maxScore(): number {
        return this.props.maxScore;
    }

    get isSumScore(): boolean {
        return this.props.isSumScore;
    }

    get reason(): string | null {
        return this.props.reason;
    }

    get recommendations(): string | null {
        return this.props.recommendations;
    }

    get isException(): boolean {
        return this.props.isException;
    }

    get citations(): readonly number[] {
        return this.props.citations;
    }

    get editedBy(): string | null {
        return this.props.editedBy;
    }

    get editedAt(): Date | null {
        return this.props.editedAt === null ? null : new Date(this.props.editedAt);
    }

    protected validate({ metricId }: CallMetricScoreProps): void {
        if (metricId.trim() === '') {
            throw new ArgumentInvalidError('Call metric score metricId must not be blank');
        }
    }
}
