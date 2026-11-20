import { ValueObject } from '../../../../shared/ddd';
import { ArgumentInvalidError } from '../../../../shared/errors';

export interface MetricGradeProps {
    value: number;
    description: string | null;
}

/** One selectable score level of a metric; unique within a metric by `value`. */
export class MetricGrade extends ValueObject<MetricGradeProps> {
    constructor(props: MetricGradeProps) {
        super(props);
        Object.freeze(this);
    }

    get value(): number {
        return this.props.value;
    }

    get description(): string | null {
        return this.props.description;
    }

    protected validate({ value }: MetricGradeProps): void {
        if (!Number.isFinite(value)) {
            throw new ArgumentInvalidError('Metric grade value must be a finite number');
        }
    }
}
