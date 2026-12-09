import type { DailyQualityReport } from '../quality-report/daily-quality-report';

export abstract class DailyQualityReportRepositoryPort {
    /** Вставка результата, если за дату его нет (ON CONFLICT DO NOTHING); возвращает сохранённый. */
    abstract createIfAbsent(report: DailyQualityReport): Promise<DailyQualityReport>;

    abstract find(reportDate: string): Promise<DailyQualityReport | null>;

    /** Последний результат того же месяца отчёта с датой раньше beforeDate. */
    abstract findBaseline(
        reportMonth: string,
        beforeDate: string,
    ): Promise<DailyQualityReport | null>;

    /** pending или протухший sending (reservedAt < staleBefore) -> sending; иначе null. */
    abstract reserve(
        reportDate: string,
        now: Date,
        staleBefore: Date,
    ): Promise<DailyQualityReport | null>;

    abstract save(report: DailyQualityReport): Promise<void>;

    /** Удалить отчёты (с отделами) за даты формирования [fromDate, toDate] включительно; возвращает число удалённых. */
    abstract deleteBetween(fromDate: string, toDate: string): Promise<number>;
}
