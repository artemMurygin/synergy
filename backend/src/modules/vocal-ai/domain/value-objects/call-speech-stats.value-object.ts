import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface CallSpeechStatsProps {
    managerSpeed: number | null;
    managerPart: number | null;
    clientSpeed: number | null;
    clientPart: number | null;
}

export interface CallSpeechStatsApiInput {
    managerSpeechSpeed?: string | number | null;
    managerSpeechPart?: string | number | null;
    clientSpeechSpeed?: string | number | null;
    clientSpeechPart?: string | number | null;
}

function parseNumber(raw: string | number | null | undefined): number | null {
    if (raw === null || raw === undefined) {
        return null;
    }
    if (typeof raw === 'number') {
        return Number.isFinite(raw) ? raw : null;
    }
    const cleaned = raw.trim().replace(/%$/, '').trim().replace(',', '.');
    if (cleaned === '') {
        return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
}

/** Доля речи вне 0..100 в данных VocalAI считается неизвестной, а не ошибкой звонка. */
function parseShare(raw: string | number | null | undefined): number | null {
    const share = parseNumber(raw);
    return share !== null && share >= 0 && share <= 100 ? share : null;
}

/** Статистика речи: скорость и доля речи менеджера и клиента (доля в процентах 0..100). */
export class CallSpeechStats extends ValueObject<CallSpeechStatsProps> {
    constructor(props: CallSpeechStatsProps) {
        super({
            managerSpeed: props.managerSpeed,
            managerPart: props.managerPart,
            clientSpeed: props.clientSpeed,
            clientPart: props.clientPart,
        });
        Object.freeze(this);
    }

    static fromApi(input: CallSpeechStatsApiInput): CallSpeechStats {
        return new CallSpeechStats({
            managerSpeed: parseNumber(input.managerSpeechSpeed),
            managerPart: parseShare(input.managerSpeechPart),
            clientSpeed: parseNumber(input.clientSpeechSpeed),
            clientPart: parseShare(input.clientSpeechPart),
        });
    }

    get managerSpeed(): number | null {
        return this.props.managerSpeed;
    }

    get managerPart(): number | null {
        return this.props.managerPart;
    }

    get clientSpeed(): number | null {
        return this.props.clientSpeed;
    }

    get clientPart(): number | null {
        return this.props.clientPart;
    }

    protected validate({ managerPart, clientPart }: CallSpeechStatsProps): void {
        for (const part of [managerPart, clientPart]) {
            if (part !== null && (part < 0 || part > 100)) {
                throw new ArgumentInvalidError('Speech share must be within 0..100');
            }
        }
    }
}
