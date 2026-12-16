import type { PersonalQualityReport } from '../personal-report/personal-quality-report';
import type { QualityScore } from '../quality-report/quality-score';

export interface EmployeeBaselineSnapshot {
    date: string;
    score: QualityScore;
}

export abstract class PersonalReportRepositoryPort {
    /** Вставка отчёта и сотрудников одной транзакцией, если за (дату, отдел) его нет; возвращает сохранённый. */
    abstract createIfAbsent(report: PersonalQualityReport): Promise<PersonalQualityReport>;

    abstract find(reportDate: string, departmentId: string): Promise<PersonalQualityReport | null>;

    /** Последний снимок каждого ключа в месяце reportMonth с датой раньше beforeDate, отдел не учитывается. */
    abstract findBaselines(
        employeeKeys: readonly string[],
        reportMonth: string,
        beforeDate: string,
    ): Promise<Map<string, EmployeeBaselineSnapshot>>;

    /** pending или протухший sending (reservedAt < staleBefore) -> sending; иначе null. */
    abstract reserve(
        reportDate: string,
        departmentId: string,
        now: Date,
        staleBefore: Date,
    ): Promise<PersonalQualityReport | null>;

    /** Статус, sentParts, messageIds, причина, времена. */
    abstract save(report: PersonalQualityReport): Promise<void>;

    /** Удалить отчёты (со снимками) за даты [from, to] включительно; возвращает число удалённых. */
    abstract deleteBetween(from: string, to: string, departmentId?: string): Promise<number>;
}
