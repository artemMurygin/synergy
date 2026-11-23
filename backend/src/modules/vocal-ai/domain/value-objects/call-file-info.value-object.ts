import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallFileInfoProps {
    fileId: number | null;
    name: string | null;
    extension: string | null;
    sizeKb: number | null;
    durationSeconds: number | null;
    isDeleted: boolean;
}

/** Метаданные файла записи. Ссылка на скачивание (file_url) намеренно не хранится. */
export class CallFileInfo extends ValueObject<CallFileInfoProps> {
    constructor(props: CallFileInfoProps) {
        super({
            fileId: props.fileId,
            name: props.name,
            extension: props.extension,
            sizeKb: props.sizeKb,
            durationSeconds: props.durationSeconds,
            isDeleted: props.isDeleted,
        });
        Object.freeze(this);
    }

    get fileId(): number | null {
        return this.props.fileId;
    }

    get name(): string | null {
        return this.props.name;
    }

    get extension(): string | null {
        return this.props.extension;
    }

    get sizeKb(): number | null {
        return this.props.sizeKb;
    }

    get durationSeconds(): number | null {
        return this.props.durationSeconds;
    }

    get isDeleted(): boolean {
        return this.props.isDeleted;
    }

    protected validate({ sizeKb, durationSeconds }: CallFileInfoProps): void {
        if (
            durationSeconds !== null &&
            (!Number.isFinite(durationSeconds) || durationSeconds < 0)
        ) {
            throw new ArgumentInvalidError('Call file duration must be a non-negative number');
        }
        if (sizeKb !== null && (!Number.isFinite(sizeKb) || sizeKb < 0)) {
            throw new ArgumentInvalidError('Call file size must be a non-negative number');
        }
    }
}
