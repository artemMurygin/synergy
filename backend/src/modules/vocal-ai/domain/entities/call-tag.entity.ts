import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallTagProps {
    callId: number;
    tagId: string;
    tagValueId: string;
}

/** Значение тега звонка. Название тега и текст значения живут в справочнике. */
export class CallTag extends ValueObject<CallTagProps> {
    constructor(props: CallTagProps) {
        super(props);
        Object.freeze(this);
    }

    get callId(): number {
        return this.props.callId;
    }

    get tagId(): string {
        return this.props.tagId;
    }

    get tagValueId(): string {
        return this.props.tagValueId;
    }

    protected validate({ tagId, tagValueId }: CallTagProps): void {
        if (tagId.trim() === '') {
            throw new ArgumentInvalidError('Call tag tagId must not be blank');
        }
        if (tagValueId.trim() === '') {
            throw new ArgumentInvalidError('Call tag tagValueId must not be blank');
        }
    }
}
