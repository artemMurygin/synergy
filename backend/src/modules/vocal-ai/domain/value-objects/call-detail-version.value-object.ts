import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallDetailVersionProps {
    scoredAt: Date | null;
    rescoredAt: Date | null;
    isTranscription: boolean;
}

/** Версия детализации звонка: меняется при (пере)оценке или появлении транскрипции. */
export class CallDetailVersion extends ValueObject<CallDetailVersionProps> {
    constructor(props: CallDetailVersionProps) {
        super({
            scoredAt: props.scoredAt === null ? null : new Date(props.scoredAt),
            rescoredAt: props.rescoredAt === null ? null : new Date(props.rescoredAt),
            isTranscription: props.isTranscription,
        });
        Object.freeze(this);
    }

    get scoredAt(): Date | null {
        return this.props.scoredAt === null ? null : new Date(this.props.scoredAt);
    }

    get rescoredAt(): Date | null {
        return this.props.rescoredAt === null ? null : new Date(this.props.rescoredAt);
    }

    get isTranscription(): boolean {
        return this.props.isTranscription;
    }

    /** `{rescoredAt ?? scoredAt ?? 'none'}:{isTranscription}` */
    get key(): string {
        const moment = this.props.rescoredAt ?? this.props.scoredAt;
        return `${moment === null ? 'none' : moment.toISOString()}:${String(this.props.isTranscription)}`;
    }

    equals(other?: ValueObject<CallDetailVersionProps>): boolean {
        if (!(other instanceof CallDetailVersion)) {
            return false;
        }
        return (
            this.key === other.key &&
            this.props.scoredAt?.getTime() === other.props.scoredAt?.getTime() &&
            this.props.rescoredAt?.getTime() === other.props.rescoredAt?.getTime() &&
            this.props.isTranscription === other.props.isTranscription
        );
    }

    protected validate({ scoredAt, rescoredAt }: CallDetailVersionProps): void {
        for (const date of [scoredAt, rescoredAt]) {
            if (date !== null && Number.isNaN(date.getTime())) {
                throw new ArgumentInvalidError('Call detail version dates must be valid');
            }
        }
    }
}
