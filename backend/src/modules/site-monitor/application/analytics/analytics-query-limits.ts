import { ArgumentInvalidError } from '../../../../shared/errors';

export interface AnalyticsQueryLimitsProps {
    maxRows: number;
    timeoutMs: number;
    workMemMb: number;
    cellMaxChars: number;
}

/** Ограничения выполнения аналитического запроса: все значения положительные целые. */
export class AnalyticsQueryLimits {
    private constructor(
        readonly maxRows: number,
        readonly timeoutMs: number,
        readonly workMemMb: number,
        readonly cellMaxChars: number,
    ) {}

    static of(props: AnalyticsQueryLimitsProps): AnalyticsQueryLimits {
        for (const [name, value] of Object.entries(props)) {
            if (!Number.isInteger(value) || value <= 0) {
                throw new ArgumentInvalidError(`${name} must be a positive integer`);
            }
        }
        return new AnalyticsQueryLimits(
            props.maxRows,
            props.timeoutMs,
            props.workMemMb,
            props.cellMaxChars,
        );
    }
}
