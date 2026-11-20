import { ValueObject } from '../../../../shared/ddd';

export type CallJsonObject = Record<string, unknown>;

export interface CallCustomFieldsProps {
    field1?: string | null;
    field2?: string | null;
    field3?: string | null;
    field4?: string | null;
    field5?: string | null;
    field6?: string | null;
    fieldAi?: string | null;
    additionalFields?: CallJsonObject | null;
    callMetadata?: CallJsonObject | null;
}

interface NormalizedProps {
    field1: string | null;
    field2: string | null;
    field3: string | null;
    field4: string | null;
    field5: string | null;
    field6: string | null;
    fieldAi: string | null;
    additionalFields: CallJsonObject | null;
    callMetadata: CallJsonObject | null;
}

function cloneObject(value: CallJsonObject | null | undefined): CallJsonObject | null {
    return value === null || value === undefined ? null : structuredClone<CallJsonObject>(value);
}

/** Пользовательские поля звонка field1..6, ИИ-поле, дополнительные поля и метаданные. */
export class CallCustomFields extends ValueObject<NormalizedProps> {
    constructor(props: CallCustomFieldsProps) {
        super({
            field1: props.field1 ?? null,
            field2: props.field2 ?? null,
            field3: props.field3 ?? null,
            field4: props.field4 ?? null,
            field5: props.field5 ?? null,
            field6: props.field6 ?? null,
            fieldAi: props.fieldAi ?? null,
            additionalFields: cloneObject(props.additionalFields),
            callMetadata: cloneObject(props.callMetadata),
        });
        Object.freeze(this);
    }

    static empty(): CallCustomFields {
        return new CallCustomFields({});
    }

    get field1(): string | null {
        return this.props.field1;
    }

    get field2(): string | null {
        return this.props.field2;
    }

    get field3(): string | null {
        return this.props.field3;
    }

    get field4(): string | null {
        return this.props.field4;
    }

    get field5(): string | null {
        return this.props.field5;
    }

    get field6(): string | null {
        return this.props.field6;
    }

    get fieldAi(): string | null {
        return this.props.fieldAi;
    }

    get additionalFields(): CallJsonObject | null {
        return cloneObject(this.props.additionalFields);
    }

    get callMetadata(): CallJsonObject | null {
        return cloneObject(this.props.callMetadata);
    }

    protected validate(): void {
        // Все поля необязательны.
    }
}
