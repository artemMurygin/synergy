import type { DailyQualityReport } from './daily-quality-report';

/** Изменения к базе в десятых процента; null — изменения нет (нет базы или отдела в базе). */
export interface ReportComparison {
    readonly companyDelta: number | null;
    readonly deltaByKey: ReadonlyMap<string, number | null>;
}

export const compareWithBaseline = (
    current: DailyQualityReport,
    baseline: DailyQualityReport | null,
): ReportComparison => {
    const baselineByKey = new Map(baseline?.departments.map((d) => [d.department.key, d.score]));
    const deltaByKey = new Map<string, number | null>();
    for (const d of current.departments) {
        const base = baselineByKey.get(d.department.key);
        deltaByKey.set(d.department.key, base ? d.score.minus(base) : null);
    }
    return {
        companyDelta: baseline ? current.company.minus(baseline.company) : null,
        deltaByKey,
    };
};
