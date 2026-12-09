import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../../database/postgres/transaction-runner.port';
import { DailyQualityReportRepositoryPort } from '../../../domain/ports/daily-quality-report-repository.port';
import {
    DailyQualityReport,
    type QualityReportStatus,
} from '../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';

const reportRow = z.object({
    report_date: z.string(),
    project_id: z.string(),
    period_to: z.number(),
    company_score: z.number(),
    calls: z.number().int(),
    status: z.enum(['pending', 'sending', 'sent', 'failed', 'skipped']),
    reserved_at: z.number().nullable(),
    sent_at: z.number().nullable(),
    message_id: z.string().nullable(),
    failure_reason: z.string().nullable(),
});

const departmentRow = z.object({
    department_key: z.string(),
    label: z.string(),
    score: z.number(),
    calls: z.number().int(),
});

type ReportRow = z.infer<typeof reportRow>;

const REPORT_COLUMNS = sql.fragment`
    report_date::text AS report_date, project_id, period_to, company_score::float8 AS company_score,
    calls, status, reserved_at, sent_at, message_id::text AS message_id, failure_reason`;

const toDate = (ms: number | null): Date | null => (ms === null ? null : new Date(ms));

const tenths = (score: number): number => Math.round(score * 10);

@Injectable()
export class DailyQualityReportRepository extends DailyQualityReportRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async createIfAbsent(report: DailyQualityReport): Promise<DailyQualityReport> {
        const { reportDate } = report.period;
        await this.transactions.run(async () => {
            const db = this.transactions.executor();
            const inserted = await db.maybeOne(sql.unsafe`
                INSERT INTO vocal_ai_quality_reports (
                    report_date, report_month, project_id, period_from, period_to,
                    company_score, calls, status, reserved_at, sent_at, message_id, failure_reason
                ) VALUES (
                    ${reportDate}, ${report.period.reportMonth}, ${report.projectId},
                    ${report.period.from.toISOString()}, ${report.period.to.toISOString()},
                    ${report.company.percent}, ${report.companyCalls}, ${report.status},
                    ${report.reservedAt?.toISOString() ?? null}, ${report.sentAt?.toISOString() ?? null},
                    ${report.messageId?.toString() ?? null}, ${report.failureReason}
                )
                ON CONFLICT (report_date) DO NOTHING
                RETURNING report_date`);
            if (inserted === null) return;
            for (const d of report.departments) {
                await db.query(sql.unsafe`
                    INSERT INTO vocal_ai_quality_report_departments
                        (report_date, department_key, label, score, calls)
                    VALUES (${reportDate}, ${d.department.key}, ${d.department.label},
                            ${d.score.percent}, ${d.calls})`);
            }
        });
        const saved = await this.find(reportDate);
        if (saved === null) throw new Error(`Quality report ${reportDate} was not stored`);
        return saved;
    }

    async find(reportDate: string): Promise<DailyQualityReport | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${REPORT_COLUMNS} FROM vocal_ai_quality_reports
            WHERE report_date = ${reportDate}`);
        return row === null ? null : this.hydrate(reportRow.parse(row));
    }

    async findBaseline(
        reportMonth: string,
        beforeDate: string,
    ): Promise<DailyQualityReport | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${REPORT_COLUMNS} FROM vocal_ai_quality_reports
            WHERE report_month = ${reportMonth} AND report_date < ${beforeDate}
            ORDER BY report_date DESC
            LIMIT 1`);
        return row === null ? null : this.hydrate(reportRow.parse(row));
    }

    async reserve(
        reportDate: string,
        now: Date,
        staleBefore: Date,
    ): Promise<DailyQualityReport | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            UPDATE vocal_ai_quality_reports
            SET status = 'sending', reserved_at = ${now.toISOString()}
            WHERE report_date = ${reportDate}
              AND (status = 'pending'
                   OR (status = 'sending' AND reserved_at < ${staleBefore.toISOString()}))
            RETURNING ${REPORT_COLUMNS}`);
        return row === null ? null : this.hydrate(reportRow.parse(row));
    }

    async save(report: DailyQualityReport): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            UPDATE vocal_ai_quality_reports
            SET status = ${report.status},
                reserved_at = ${report.reservedAt?.toISOString() ?? null},
                sent_at = ${report.sentAt?.toISOString() ?? null},
                message_id = ${report.messageId?.toString() ?? null},
                failure_reason = ${report.failureReason}
            WHERE report_date = ${report.period.reportDate}`);
    }

    private async hydrate(row: ReportRow): Promise<DailyQualityReport> {
        const departments = await this.transactions.executor().any(sql.unsafe`
            SELECT department_key, label, score::float8 AS score, calls
            FROM vocal_ai_quality_report_departments
            WHERE report_date = ${row.report_date}`);
        return DailyQualityReport.restore({
            // Период восстанавливается по period_to: он совпадает с моментом формирования
            // (не 1-е число) либо с полуночью МСК 1-го числа, оба случая дают тот же период.
            period: ReportPeriod.forFormation(new Date(row.period_to)),
            projectId: row.project_id,
            company: QualityScore.fromTenths(tenths(row.company_score)),
            companyCalls: row.calls,
            departments: departments.map((d) => {
                const parsed = departmentRow.parse(d);
                return DepartmentScore.create(
                    SalesDepartment.fromFieldValue(parsed.department_key) ??
                        (() => {
                            throw new Error('Empty department key in stored report');
                        })(),
                    QualityScore.fromTenths(tenths(parsed.score)),
                    parsed.calls,
                );
            }),
            status: row.status satisfies QualityReportStatus,
            reservedAt: toDate(row.reserved_at),
            sentAt: toDate(row.sent_at),
            messageId: row.message_id === null ? null : BigInt(row.message_id),
            failureReason: row.failure_reason,
        });
    }

    async deleteBetween(fromDate: string, toDate: string): Promise<number> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            DELETE FROM vocal_ai_quality_reports
            WHERE report_date BETWEEN ${fromDate} AND ${toDate}
            RETURNING report_date`);
        return rows.length;
    }
}
