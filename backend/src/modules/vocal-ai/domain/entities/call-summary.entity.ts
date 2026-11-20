import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallSummaryProps {
    callId: number;
    summaryTypeId: string;
    summaryText: string;
}

/** Саммари звонка по типу блока. Название блока живёт в справочнике. */
export class CallSummary extends ValueObject<CallSummaryProps> {
    constructor(props: CallSummaryProps) {
        super(props);
        Object.freeze(this);
    }

    get callId(): number {
        return this.props.callId;
    }

    get summaryTypeId(): string {
        return this.props.summaryTypeId;
    }

    get summaryText(): string {
        return this.props.summaryText;
    }

    protected validate({ summaryTypeId }: CallSummaryProps): void {
        if (summaryTypeId.trim() === '') {
            throw new ArgumentInvalidError('Call summary summaryTypeId must not be blank');
        }
    }
}
