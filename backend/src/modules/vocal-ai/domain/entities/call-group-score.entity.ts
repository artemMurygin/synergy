import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallGroupScoreProps {
    callId: number;
    groupId: string;
    scoreSum: number;
    scoreSumMax: number;
}

/** Снимок баллов звонка по группе метрик. Название группы живёт в справочнике. */
export class CallGroupScore extends ValueObject<CallGroupScoreProps> {
    constructor(props: CallGroupScoreProps) {
        super(props);
        Object.freeze(this);
    }

    get callId(): number {
        return this.props.callId;
    }

    get groupId(): string {
        return this.props.groupId;
    }

    get scoreSum(): number {
        return this.props.scoreSum;
    }

    get scoreSumMax(): number {
        return this.props.scoreSumMax;
    }

    protected validate({ groupId }: CallGroupScoreProps): void {
        if (groupId.trim() === '') {
            throw new ArgumentInvalidError('Call group score groupId must not be blank');
        }
    }
}
