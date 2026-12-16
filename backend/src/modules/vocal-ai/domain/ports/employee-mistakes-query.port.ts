import type { TimeRange } from './employee-score-query.port';

export interface EmployeeMistakeRow {
    employeeKey: string;
    metricId: string;
    title: string;
    /** Число звонков за сутки, в которых критерий провален. */
    count: number;
    /** Пояснения оценки по проваленным звонкам (не больше maxReasons, обрезаны до reasonMaxChars). */
    reasons: string[];
}

export abstract class EmployeeMistakesQueryPort {
    /** Проваленные критерии основной группы по сотрудникам за сутки. */
    abstract mistakesForDay(
        projectId: string,
        groupId: string,
        emails: readonly string[],
        day: TimeRange,
        maxReasons: number,
        reasonMaxChars: number,
    ): Promise<EmployeeMistakeRow[]>;
}
