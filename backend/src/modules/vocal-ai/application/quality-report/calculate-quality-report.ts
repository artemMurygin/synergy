import type { QualityScoreQueryPort } from '../../domain/ports/quality-score-query.port';
import { DailyQualityReport } from '../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../domain/quality-report/department-score';
import { QualityScore } from '../../domain/quality-report/quality-score';
import type { ReportPeriod } from '../../domain/quality-report/report-period';
import { SalesDepartment } from '../../domain/quality-report/sales-department';

/** Расчёт отчёта за период по оценённым звонкам проекта; null — оценённых звонков нет. Ничего не сохраняет. */
export async function calculateQualityReport(
    scores: QualityScoreQueryPort,
    settings: { readonly projectId: string; readonly mainMetricGroupId: string },
    period: ReportPeriod,
): Promise<DailyQualityReport | null> {
    const { projectId, mainMetricGroupId } = settings;
    const result = await scores.scoresForPeriod(
        projectId,
        mainMetricGroupId,
        period.from,
        period.to,
    );
    if (result.company === null) return null;

    const departments: DepartmentScore[] = [];
    for (const d of result.departments) {
        const department = SalesDepartment.fromFieldValue(d.fieldValue);
        if (department === null) continue;
        departments.push(
            DepartmentScore.create(department, QualityScore.fromPercent(d.percent), d.calls),
        );
    }
    return DailyQualityReport.create({
        period,
        projectId,
        company: QualityScore.fromPercent(result.company.percent),
        companyCalls: result.company.calls,
        departments,
    });
}

const FORMATION_TIME_MSK = 'T09:00:00+03:00';

/**
 * Момент формирования для ручного запуска: `at` (ISO с часовым поясом) — ровно этот момент;
 * `reportDate` (YYYY-MM-DD, МСК) — как cron в 09:00 этого дня; иначе `now`.
 */
export function formationMoment(
    moment: { readonly reportDate?: string; readonly at?: string },
    now: Date,
): Date {
    if (moment.at !== undefined) return new Date(moment.at);
    if (moment.reportDate !== undefined)
        return new Date(`${moment.reportDate}${FORMATION_TIME_MSK}`);
    return now;
}
