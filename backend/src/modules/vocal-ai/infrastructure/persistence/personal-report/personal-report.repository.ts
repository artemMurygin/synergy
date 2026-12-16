import { Injectable } from '@nestjs/common';
import { sql } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../../../database/postgres/transaction-runner.port';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { EmployeeMistake } from '../../../domain/personal-report/employee-mistake';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import {
    type EmployeeBaselineSnapshot,
    PersonalReportRepositoryPort,
} from '../../../domain/ports/personal-report-repository.port';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';

const reportRow = z.object({
    report_date: z.string(),
    department_id: z.string(),
    department_name: z.string(),
    head_user_id: z.string(),
    day_to: z.number(),
    period_to: z.number(),
    parts: z.array(z.string()),
    sent_parts: z.number().int(),
    message_ids: z.array(z.string()),
    status: z.enum(['pending', 'sending', 'sent', 'failed', 'skipped']),
    failure_reason: z.string().nullable(),
    reserved_at: z.number().nullable(),
    sent_at: z.number().nullable(),
});

const storedMistakes = z.array(
    z.object({
        metricId: z.string(),
        title: z.string(),
        count: z.number().int(),
        text: z.string().nullable(),
    }),
);

const employeeRow = z.object({
    employee_key: z.string(),
    full_name: z.string(),
    score: z.number(),
    calls_period: z.number().int(),
    calls_day: z.number().int(),
    baseline_date: z.string().nullable(),
    delta_tenths: z.number().int().nullable(),
    mistakes: storedMistakes,
    phrasing: z.enum(['llm', 'fallback', 'none']),
});

const baselineRow = z.object({
    employee_key: z.string(),
    report_date: z.string(),
    score: z.number(),
});

type ReportRow = z.infer<typeof reportRow>;

const REPORT_COLUMNS = sql.fragment`
    report_date::text AS report_date, department_id, department_name, head_user_id::text AS head_user_id,
    day_to, period_to, parts, sent_parts, message_ids::text[] AS message_ids, status, failure_reason,
    reserved_at, sent_at`;

const toDate = (ms: number | null): Date | null => (ms === null ? null : new Date(ms));

const tenths = (score: number): number => Math.round(score * 10);

@Injectable()
export class PersonalReportRepository extends PersonalReportRepositoryPort {
    constructor(private readonly transactions: TransactionRunnerPort) {
        super();
    }

    async createIfAbsent(report: PersonalQualityReport): Promise<PersonalQualityReport> {
        const { reportDate } = report;
        const departmentId = report.department.id;
        await this.transactions.run(async () => {
            const db = this.transactions.executor();
            const inserted = await db.maybeOne(sql.unsafe`
                INSERT INTO vocal_ai_personal_reports (
                    report_date, department_id, department_name, head_user_id, report_month,
                    period_from, period_to, day_from, day_to, parts, sent_parts, message_ids,
                    status, failure_reason, reserved_at, sent_at
                ) VALUES (
                    ${reportDate}, ${departmentId}, ${report.department.name}, ${report.headUserId},
                    ${report.period.reportMonth},
                    ${report.period.from.toISOString()}, ${report.period.to.toISOString()},
                    ${report.day.from.toISOString()}, ${report.day.to.toISOString()},
                    ${sql.array([...report.parts], 'text')}, ${report.sentParts},
                    ${sql.array(
                        report.messageIds.map((id) => id.toString()),
                        'int8',
                    )},
                    ${report.status}, ${report.failureReason},
                    ${report.reservedAt?.toISOString() ?? null}, ${report.sentAt?.toISOString() ?? null}
                )
                ON CONFLICT (report_date, department_id) DO NOTHING
                RETURNING report_date`);
            if (inserted === null) return;
            for (const e of report.employees) {
                await db.query(sql.unsafe`
                    INSERT INTO vocal_ai_personal_report_employees (
                        report_date, department_id, employee_key, full_name, report_month, score,
                        calls_period, calls_day, baseline_date, delta_tenths, mistakes, phrasing
                    ) VALUES (
                        ${reportDate}, ${departmentId}, ${e.employeeKey}, ${e.fullName},
                        ${report.period.reportMonth}, ${e.score.percent},
                        ${e.callsPeriod}, ${e.callsDay}, ${e.baseline?.date ?? null}, ${e.deltaTenths},
                        ${sql.jsonb(
                            e.mistakes.map((m) => ({
                                metricId: m.metricId,
                                title: m.title,
                                count: m.count,
                                text: m.text,
                            })),
                        )},
                        ${e.phrasing}
                    )`);
            }
        });
        const saved = await this.find(reportDate, departmentId);
        if (saved === null)
            throw new Error(`Personal report ${reportDate}/${departmentId} was not stored`);
        return saved;
    }

    async find(reportDate: string, departmentId: string): Promise<PersonalQualityReport | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            SELECT ${REPORT_COLUMNS} FROM vocal_ai_personal_reports
            WHERE report_date = ${reportDate} AND department_id = ${departmentId}`);
        return row === null ? null : this.hydrate(reportRow.parse(row));
    }

    async findBaselines(
        employeeKeys: readonly string[],
        reportMonth: string,
        beforeDate: string,
    ): Promise<Map<string, EmployeeBaselineSnapshot>> {
        const result = new Map<string, EmployeeBaselineSnapshot>();
        if (employeeKeys.length === 0) return result;
        const rows = await this.transactions.executor().any(sql.unsafe`
            SELECT DISTINCT ON (employee_key)
                   employee_key, report_date::text AS report_date, score::float8 AS score
            FROM vocal_ai_personal_report_employees
            WHERE employee_key = ANY(${sql.array([...employeeKeys], 'text')})
              AND report_month = ${reportMonth}
              AND report_date < ${beforeDate}
            ORDER BY employee_key, report_date DESC`);
        for (const r of rows) {
            const row = baselineRow.parse(r);
            result.set(row.employee_key, {
                date: row.report_date,
                score: QualityScore.fromTenths(tenths(row.score)),
            });
        }
        return result;
    }

    async reserve(
        reportDate: string,
        departmentId: string,
        now: Date,
        staleBefore: Date,
    ): Promise<PersonalQualityReport | null> {
        const row = await this.transactions.executor().maybeOne(sql.unsafe`
            UPDATE vocal_ai_personal_reports
            SET status = 'sending', reserved_at = ${now.toISOString()}
            WHERE report_date = ${reportDate} AND department_id = ${departmentId}
              AND (status = 'pending'
                   OR (status = 'sending' AND reserved_at < ${staleBefore.toISOString()}))
            RETURNING ${REPORT_COLUMNS}`);
        return row === null ? null : this.hydrate(reportRow.parse(row));
    }

    async save(report: PersonalQualityReport): Promise<void> {
        await this.transactions.executor().query(sql.unsafe`
            UPDATE vocal_ai_personal_reports
            SET status = ${report.status},
                sent_parts = ${report.sentParts},
                message_ids = ${sql.array(
                    report.messageIds.map((id) => id.toString()),
                    'int8',
                )},
                failure_reason = ${report.failureReason},
                reserved_at = ${report.reservedAt?.toISOString() ?? null},
                sent_at = ${report.sentAt?.toISOString() ?? null}
            WHERE report_date = ${report.reportDate} AND department_id = ${report.department.id}`);
    }

    async deleteBetween(from: string, to: string, departmentId?: string): Promise<number> {
        const rows = await this.transactions.executor().any(sql.unsafe`
            DELETE FROM vocal_ai_personal_reports
            WHERE report_date BETWEEN ${from} AND ${to}
              AND (${departmentId ?? null}::text IS NULL OR department_id = ${departmentId ?? null})
            RETURNING report_date`);
        return rows.length;
    }

    private async hydrate(row: ReportRow): Promise<PersonalQualityReport> {
        const employees = await this.transactions.executor().any(sql.unsafe`
            SELECT e.employee_key, e.full_name, e.score::float8 AS score, e.calls_period, e.calls_day,
                   e.baseline_date::text AS baseline_date,
                   e.delta_tenths,
                   e.mistakes, e.phrasing
            FROM vocal_ai_personal_report_employees e
            WHERE e.report_date = ${row.report_date} AND e.department_id = ${row.department_id}`);
        return PersonalQualityReport.restore({
            reportDate: row.report_date,
            department: ReportDepartment.create(row.department_id, row.department_name),
            headUserId: row.head_user_id,
            // Период и сутки восстанавливаются по границам: period_to совпадает с моментом формирования
            // (или полуночью МСК 1-го числа), day_to - с полуночью сегодняшнего дня МСК.
            period: ReportPeriod.forFormation(new Date(row.period_to)),
            day: ReportDay.forFormation(new Date(row.day_to)),
            employees: employees.map((raw) => {
                const e = employeeRow.parse(raw);
                return EmployeeDayResult.create({
                    employeeKey: e.employee_key,
                    fullName: e.full_name,
                    score: QualityScore.fromTenths(tenths(e.score)),
                    callsPeriod: e.calls_period,
                    callsDay: e.calls_day,
                    baseline:
                        // Оценка базы не хранится: она равна оценке минус изменение в десятых.
                        e.baseline_date === null || e.delta_tenths === null
                            ? null
                            : {
                                  date: e.baseline_date,
                                  score: QualityScore.fromTenths(tenths(e.score) - e.delta_tenths),
                              },
                    mistakes: e.mistakes.map((m) => EmployeeMistake.create(m)),
                    phrasing: e.phrasing,
                });
            }),
            // Несвязанные сотрудники не хранятся: они уже учтены в готовых частях сообщения.
            unlinked: [],
            parts: row.parts,
            status: row.status,
            sentParts: row.sent_parts,
            messageIds: row.message_ids.map((id) => BigInt(id)),
            failureReason: row.failure_reason,
            reservedAt: toDate(row.reserved_at),
            sentAt: toDate(row.sent_at),
        });
    }
}
