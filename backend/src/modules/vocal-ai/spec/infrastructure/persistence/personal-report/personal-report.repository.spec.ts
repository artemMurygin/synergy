import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../../database/postgres/transaction-runner';
import { EmployeeDayResult } from '../../../../domain/personal-report/employee-day-result';
import { EmployeeMistake } from '../../../../domain/personal-report/employee-mistake';
import { PersonalQualityReport } from '../../../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../../domain/personal-report/report-department';
import { QualityScore } from '../../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../../domain/quality-report/report-period';
import { PersonalReportRepository } from '../../../../infrastructure/persistence/personal-report/personal-report.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const HEAD = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-07T06:00:00Z');
const STALE = new Date('2026-12-07T05:58:00Z');

const employee = (key: string, percent: number, name = key): EmployeeDayResult =>
    EmployeeDayResult.create({
        employeeKey: key,
        fullName: name,
        score: QualityScore.fromPercent(percent),
        callsPeriod: 10,
        callsDay: 2,
        baseline: { date: '2026-12-03', score: QualityScore.fromPercent(percent - 1.5) },
        mistakes: [
            EmployeeMistake.create({
                metricId: '1',
                title: 'Приветствие',
                count: 2,
                text: 'Не поздоровался',
            }),
        ],
        phrasing: 'llm',
    });

/** Отчёт отдела за дату формирования 2026-12-<day> 09:00 МСК. */
const makeReport = (
    day: number,
    departmentId = 'd1',
    employees: EmployeeDayResult[] = [
        employee('a@x.ru', 80.4, 'Анна'),
        employee('b@x.ru', 70, 'Борис'),
    ],
): PersonalQualityReport => {
    const formedAt = new Date(`2026-12-${String(day).padStart(2, '0')}T09:00:00+03:00`);
    const period = ReportPeriod.forFormation(formedAt);
    return PersonalQualityReport.create({
        reportDate: period.reportDate,
        department: ReportDepartment.create(departmentId, `Отдел ${departmentId}`),
        headUserId: HEAD,
        period,
        day: ReportDay.forFormation(formedAt),
        employees,
        unlinked: [],
        parts: employees.length === 0 ? [] : ['часть 1', 'часть 2'],
    });
};

describe.skipIf(adminUrl === undefined)('PersonalReportRepository', () => {
    const dbName = `personal_qr_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repository: PersonalReportRepository;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        repository = new PersonalReportRepository(
            new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } })),
        );
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM vocal_ai_personal_reports');
    });

    describe('createIfAbsent / find', () => {
        it('stores the report with employees and returns the saved state', async () => {
            const saved = await repository.createIfAbsent(makeReport(8));

            expect(saved.reportDate).toBe('2026-12-08');
            expect(saved.department.id).toBe('d1');
            expect(saved.department.name).toBe('Отдел d1');
            expect(saved.headUserId).toBe(HEAD);
            expect(saved.period.reportMonth).toBe('2026-12-01');
            expect(saved.period.from).toEqual(new Date('2026-12-01T00:00:00+03:00'));
            expect(saved.period.to).toEqual(new Date('2026-12-08T09:00:00+03:00'));
            expect(saved.day.date).toBe('2026-12-07');
            expect(saved.day.from).toEqual(new Date('2026-12-07T00:00:00+03:00'));
            expect(saved.day.to).toEqual(new Date('2026-12-08T00:00:00+03:00'));
            expect(saved.parts).toEqual(['часть 1', 'часть 2']);
            expect(saved.status).toBe('pending');
            expect(saved.sentParts).toBe(0);
            expect(saved.messageIds).toEqual([]);
            expect(saved.employees.map((e) => [e.employeeKey, e.fullName, e.score.tenths])).toEqual(
                [
                    ['a@x.ru', 'Анна', 804],
                    ['b@x.ru', 'Борис', 700],
                ],
            );
            const first = saved.employees[0];
            expect(first).toMatchObject({ callsPeriod: 10, callsDay: 2, phrasing: 'llm' });
            expect(first.baseline).toEqual({
                date: '2026-12-03',
                score: QualityScore.fromPercent(78.9),
            });
            expect(first.deltaTenths).toBe(15);
            expect(first.mistakes).toEqual([
                EmployeeMistake.create({
                    metricId: '1',
                    title: 'Приветствие',
                    count: 2,
                    text: 'Не поздоровался',
                }),
            ]);
        });

        it('stores a no_calls report as skipped without employees', async () => {
            const saved = await repository.createIfAbsent(makeReport(8, 'd1', []));

            expect(saved).toMatchObject({ status: 'skipped', failureReason: 'no_calls' });
            expect(saved.parts).toEqual([]);
            expect(saved.employees).toEqual([]);
        });

        it('keeps the first report on a repeated createIfAbsent', async () => {
            await repository.createIfAbsent(makeReport(8));

            const second = await repository.createIfAbsent(
                makeReport(8, 'd1', [employee('z@x.ru', 10)]),
            );

            expect(second.employees.map((e) => e.employeeKey)).toEqual(['a@x.ru', 'b@x.ru']);
            const { rows } = await client.query('SELECT 1 FROM vocal_ai_personal_report_employees');
            expect(rows).toHaveLength(2);
        });

        it('stores nothing when employees insertion fails (single transaction)', async () => {
            const broken = EmployeeDayResult.create({
                employeeKey: 'a@x.ru',
                fullName: 'Анна',
                score: QualityScore.fromPercent(100000),
                callsPeriod: 10,
                callsDay: 2,
                baseline: null,
                mistakes: [],
                phrasing: 'none',
            });

            await expect(
                repository.createIfAbsent(makeReport(8, 'd1', [broken])),
            ).rejects.toThrow();

            const { rows } = await client.query('SELECT 1 FROM vocal_ai_personal_reports');
            expect(rows).toHaveLength(0);
        });

        it('keeps a report per department for the same date', async () => {
            await repository.createIfAbsent(makeReport(8, 'd1'));
            await repository.createIfAbsent(makeReport(8, 'd2'));

            expect((await repository.find('2026-12-08', 'd1'))?.department.id).toBe('d1');
            expect((await repository.find('2026-12-08', 'd2'))?.department.id).toBe('d2');
        });

        it('find returns null for an unknown report', async () => {
            expect(await repository.find('2026-12-08', 'd1')).toBeNull();
        });

        it('restores the 1st-of-month report with the previous month period and day', async () => {
            const formedAt = new Date('2027-01-01T09:00:00+03:00');
            const period = ReportPeriod.forFormation(formedAt);
            await repository.createIfAbsent(
                PersonalQualityReport.create({
                    reportDate: period.reportDate,
                    department: ReportDepartment.create('d1', 'Отдел'),
                    headUserId: HEAD,
                    period,
                    day: ReportDay.forFormation(formedAt),
                    employees: [employee('a@x.ru', 80)],
                    unlinked: [],
                    parts: ['часть'],
                }),
            );

            const found = await repository.find('2027-01-01', 'd1');

            expect(found?.period.reportMonth).toBe('2026-12-01');
            expect(found?.period.from).toEqual(new Date('2026-12-01T00:00:00+03:00'));
            expect(found?.period.to).toEqual(new Date('2027-01-01T00:00:00+03:00'));
            expect(found?.day.date).toBe('2026-12-31');
        });
    });

    describe('findBaselines', () => {
        it('returns the latest same-month snapshot strictly before the date, regardless of department', async () => {
            await repository.createIfAbsent(makeReport(3, 'd1', [employee('a@x.ru', 70)]));
            await repository.createIfAbsent(makeReport(5, 'd2', [employee('a@x.ru', 75)]));
            await repository.createIfAbsent(makeReport(8, 'd1', [employee('a@x.ru', 99)]));

            const map = await repository.findBaselines(['a@x.ru'], '2026-12-01', '2026-12-08');

            expect(map.get('a@x.ru')).toEqual({
                date: '2026-12-05',
                score: QualityScore.fromPercent(75),
            });
        });

        it('returns a baseline per key and omits keys without snapshots', async () => {
            await repository.createIfAbsent(
                makeReport(3, 'd1', [employee('a@x.ru', 70), employee('b@x.ru', 60)]),
            );
            await repository.createIfAbsent(makeReport(5, 'd1', [employee('a@x.ru', 72)]));

            const map = await repository.findBaselines(
                ['a@x.ru', 'b@x.ru', 'c@x.ru'],
                '2026-12-01',
                '2026-12-08',
            );

            expect(map.get('a@x.ru')?.date).toBe('2026-12-05');
            expect(map.get('b@x.ru')?.date).toBe('2026-12-03');
            expect(map.has('c@x.ru')).toBe(false);
        });

        it('ignores other months and the date itself', async () => {
            await repository.createIfAbsent(makeReport(8, 'd1', [employee('a@x.ru', 70)]));
            await client.query(
                `UPDATE vocal_ai_personal_report_employees SET report_month = '2026-11-01'
                 WHERE employee_key = 'a@x.ru'`,
            );
            await repository.createIfAbsent(makeReport(9, 'd1', [employee('a@x.ru', 80)]));

            const map = await repository.findBaselines(['a@x.ru'], '2026-12-01', '2026-12-09');

            expect(map.size).toBe(0);
        });

        it('returns an empty map for no keys', async () => {
            expect((await repository.findBaselines([], '2026-12-01', '2026-12-09')).size).toBe(0);
        });
    });

    describe('reserve', () => {
        it('moves pending to sending and sets reservedAt', async () => {
            await repository.createIfAbsent(makeReport(8));

            const reserved = await repository.reserve('2026-12-08', 'd1', NOW, STALE);

            expect(reserved?.status).toBe('sending');
            expect(reserved?.reservedAt).toEqual(NOW);
            expect(reserved?.employees).toHaveLength(2);
        });

        it('returns null for an unknown report and for other department', async () => {
            expect(await repository.reserve('2026-12-08', 'd1', NOW, STALE)).toBeNull();
            await repository.createIfAbsent(makeReport(8, 'd1'));
            expect(await repository.reserve('2026-12-08', 'd2', NOW, STALE)).toBeNull();
        });

        it('returns null for a fresh sending reservation and takes over a stale one', async () => {
            await repository.createIfAbsent(makeReport(8));
            await repository.reserve('2026-12-08', 'd1', NOW, STALE);

            expect(await repository.reserve('2026-12-08', 'd1', NOW, STALE)).toBeNull();

            const later = new Date('2026-12-07T06:05:00Z');
            const taken = await repository.reserve(
                '2026-12-08',
                'd1',
                later,
                new Date('2026-12-07T06:03:00Z'),
            );
            expect(taken?.reservedAt).toEqual(later);
        });

        it('does not reserve sent or skipped reports', async () => {
            await repository.createIfAbsent(makeReport(8, 'd1', []));
            expect(await repository.reserve('2026-12-08', 'd1', NOW, STALE)).toBeNull();
        });

        it('lets exactly one of two parallel reserves succeed', async () => {
            await repository.createIfAbsent(makeReport(8));

            const results = await Promise.all([
                repository.reserve('2026-12-08', 'd1', NOW, STALE),
                repository.reserve('2026-12-08', 'd1', NOW, STALE),
            ]);

            expect(results.filter((r) => r !== null)).toHaveLength(1);
        });
    });

    describe('save', () => {
        it('persists partial progress: sentParts and messageIds', async () => {
            await repository.createIfAbsent(makeReport(8));
            const reserved = await repository.reserve('2026-12-08', 'd1', NOW, STALE);
            reserved?.markPartSent(101n);
            reserved?.releaseForRetry();
            if (reserved === null) throw new Error('not reserved');
            await repository.save(reserved);

            const found = await repository.find('2026-12-08', 'd1');

            expect(found).toMatchObject({ status: 'pending', sentParts: 1, reservedAt: null });
            expect(found?.messageIds).toEqual([101n]);
        });

        it('persists a sent report with all parts and sentAt', async () => {
            await repository.createIfAbsent(makeReport(8));
            const report = await repository.reserve('2026-12-08', 'd1', NOW, STALE);
            if (report === null) throw new Error('not reserved');
            report.markPartSent(101n);
            report.markPartSent(102n);
            report.markSent(NOW);
            await repository.save(report);

            const found = await repository.find('2026-12-08', 'd1');

            expect(found).toMatchObject({ status: 'sent', sentParts: 2, sentAt: NOW });
            expect(found?.messageIds).toEqual([101n, 102n]);
        });

        it('persists a failed report with the reason', async () => {
            await repository.createIfAbsent(makeReport(8));
            const report = await repository.reserve('2026-12-08', 'd1', NOW, STALE);
            if (report === null) throw new Error('not reserved');
            report.markFailed('chat not found');
            await repository.save(report);

            expect(await repository.find('2026-12-08', 'd1')).toMatchObject({
                status: 'failed',
                failureReason: 'chat not found',
            });
        });

        it('persists a skipped report with the reason', async () => {
            const report = await repository.createIfAbsent(makeReport(8));
            report.skip('manual_no_send');
            await repository.save(report);

            expect(await repository.find('2026-12-08', 'd1')).toMatchObject({
                status: 'skipped',
                failureReason: 'manual_no_send',
            });
        });
    });

    describe('deleteBetween', () => {
        it('deletes reports in the date range inclusive with employees and returns the count', async () => {
            for (const day of [7, 8, 9, 10]) await repository.createIfAbsent(makeReport(day));

            const deleted = await repository.deleteBetween('2026-12-08', '2026-12-09');

            expect(deleted).toBe(2);
            expect(await repository.find('2026-12-08', 'd1')).toBeNull();
            expect(await repository.find('2026-12-09', 'd1')).toBeNull();
            expect(await repository.find('2026-12-07', 'd1')).not.toBeNull();
            expect(await repository.find('2026-12-10', 'd1')).not.toBeNull();
            const { rows } = await client.query(
                `SELECT count(*)::int AS n FROM vocal_ai_personal_report_employees
                 WHERE report_date BETWEEN '2026-12-08' AND '2026-12-09'`,
            );
            expect(rows[0]).toEqual({ n: 0 });
        });

        it('limits deletion to one department when given', async () => {
            await repository.createIfAbsent(makeReport(8, 'd1'));
            await repository.createIfAbsent(makeReport(8, 'd2'));

            const deleted = await repository.deleteBetween('2026-12-08', '2026-12-08', 'd1');

            expect(deleted).toBe(1);
            expect(await repository.find('2026-12-08', 'd1')).toBeNull();
            expect(await repository.find('2026-12-08', 'd2')).not.toBeNull();
        });
    });
});
