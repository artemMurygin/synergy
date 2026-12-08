import type { QualityScoreQueryPort } from '../../domain/ports/quality-score-query.port';
import { DailyQualityReport } from '../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../domain/quality-report/department-score';
import { QualityScore } from '../../domain/quality-report/quality-score';
import type { ReportPeriod } from '../../domain/quality-report/report-period';
import { SalesDepartment } from '../../domain/quality-report/sales-department';

/** Расчёт отчёта за период по оценённым звонкам проекта; null — оценённых звонков нет. Ничего не сохраняет. */
export async function calculateQualityReport(
    scores: QualityScoreQueryPort,
    projectId: string,
    period: ReportPeriod,
): Promise<DailyQualityReport | null> {
    const result = await scores.scoresForPeriod(projectId, period.from, period.to);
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
