import { ArgumentInvalidError } from '../../../../shared/errors';

export type UnlinkedReason = 'no_email' | 'email_not_in_calls';

export interface UnlinkedEmployee {
    id: string;
    name: string;
    reason: UnlinkedReason;
}

export interface UnlinkedEmployeesProps {
    employees: readonly UnlinkedEmployee[];
    /** Число активных сотрудников запрошенных отделов без email (без имён). */
    departmentsWithoutEmailCount: number;
}

/** Результат проверки связи сотрудников с звонками: кого нельзя связать и почему. Неизменяем. */
export class UnlinkedEmployees {
    readonly employees: readonly UnlinkedEmployee[];
    readonly departmentsWithoutEmailCount: number;

    private constructor(props: UnlinkedEmployeesProps) {
        this.employees = Object.freeze(props.employees.map((e) => Object.freeze({ ...e })));
        this.departmentsWithoutEmailCount = props.departmentsWithoutEmailCount;
        Object.freeze(this);
    }

    static create(props: UnlinkedEmployeesProps): UnlinkedEmployees {
        if (
            !Number.isInteger(props.departmentsWithoutEmailCount) ||
            props.departmentsWithoutEmailCount < 0
        ) {
            throw new ArgumentInvalidError(
                'departmentsWithoutEmailCount: неотрицательное целое число',
            );
        }
        return new UnlinkedEmployees(props);
    }

    static empty(): UnlinkedEmployees {
        return new UnlinkedEmployees({ employees: [], departmentsWithoutEmailCount: 0 });
    }

    isEmpty(): boolean {
        return this.employees.length === 0 && this.departmentsWithoutEmailCount === 0;
    }
}
