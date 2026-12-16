export interface TimeRange {
    from: Date;
    to: Date;
}

export interface EmployeeScoreRow {
    /** Нормализованный email сотрудника. */
    employeeKey: string;
    /** Оценка за период в процентах. */
    percent: number;
    callsPeriod: number;
    callsDay: number;
}

export abstract class EmployeeScoreQueryPort {
    /** Оценка и число звонков сотрудников (по email) за период и за сутки; только сотрудники со звонками. */
    abstract scoresForPeriod(
        projectId: string,
        groupId: string,
        emails: readonly string[],
        period: TimeRange,
        day: TimeRange,
    ): Promise<EmployeeScoreRow[]>;
}
