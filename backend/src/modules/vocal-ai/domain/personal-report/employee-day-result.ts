import { ArgumentInvalidError } from '../../../../shared/errors';
import type { QualityScore } from '../quality-report/quality-score';
import type { EmployeeMistake } from './employee-mistake';

export type PhrasingSource = 'llm' | 'fallback' | 'none';

export interface EmployeeBaseline {
    /** Дата отчёта, снимок которого служит базой (YYYY-MM-DD). */
    date: string;
    score: QualityScore;
}

export interface EmployeeDayResultProps {
    /** Нормализованный email сотрудника. */
    employeeKey: string;
    fullName: string;
    /** Оценка с начала месяца (периода отчёта). */
    score: QualityScore;
    callsPeriod: number;
    /** Число оценённых звонков за вчера, не меньше 1. */
    callsDay: number;
    baseline: EmployeeBaseline | null;
    mistakes: readonly EmployeeMistake[];
    phrasing: PhrasingSource;
}

/** Снимок сотрудника в личном отчёте: оценка, звонки вчера, база сравнения и ошибки. Неизменяем. */
export class EmployeeDayResult {
    private constructor(private readonly props: EmployeeDayResultProps) {
        Object.freeze(this);
    }

    static create(props: EmployeeDayResultProps): EmployeeDayResult {
        if (props.employeeKey.trim() === '') {
            throw new ArgumentInvalidError('Ключ сотрудника не может быть пустым');
        }
        if (!Number.isInteger(props.callsDay) || props.callsDay < 1) {
            throw new ArgumentInvalidError('callsDay: целое число не меньше 1');
        }
        if (!Number.isInteger(props.callsPeriod) || props.callsPeriod < props.callsDay) {
            throw new ArgumentInvalidError('callsPeriod: целое число не меньше callsDay');
        }
        return new EmployeeDayResult({ ...props, mistakes: [...props.mistakes] });
    }

    get employeeKey(): string {
        return this.props.employeeKey;
    }
    get fullName(): string {
        return this.props.fullName;
    }
    get score(): QualityScore {
        return this.props.score;
    }
    get callsPeriod(): number {
        return this.props.callsPeriod;
    }
    get callsDay(): number {
        return this.props.callsDay;
    }
    get baseline(): EmployeeBaseline | null {
        return this.props.baseline;
    }
    get mistakes(): readonly EmployeeMistake[] {
        return this.props.mistakes;
    }
    get phrasing(): PhrasingSource {
        return this.props.phrasing;
    }

    /** Изменение в десятых: разность округлённых оценок; null без базы. */
    get deltaTenths(): number | null {
        return this.props.baseline === null
            ? null
            : this.props.score.minus(this.props.baseline.score);
    }
}
