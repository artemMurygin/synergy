import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../../database/postgres/transaction-runner';
import { DailyQualityReport } from '../../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../../domain/quality-report/department-score';
import { QualityScore } from '../../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../../domain/quality-report/sales-department';
import { DailyQualityReportRepository } from '../../../../infrastructure/persistence/quality-report/daily-quality-report.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const dept = (raw: string, percent: number, calls: number): DepartmentScore => {
    const department = SalesDepartment.fromFieldValue(raw);
    if (department === null) throw new Error('bad department');
    return DepartmentScore.create(department, QualityScore.fromPercent(percent), calls);
};

/** Отчёт за дату формирования 2026-12-<day> 09:00 МСК. */
const makeReport = (day: number, company = 76.3): DailyQualityReport =>
    DailyQualityReport.create({
        period: ReportPeriod.forFormation(
            new Date(`2026-12-${String(day).padStart(2, '0')}T09:00:00+03:00`),
        ),
        projectId: '515',
        company: QualityScore.fromPercent(company),
        companyCalls: 12,
        departments: [dept('10', 82.2, 5), dept('12', 68.4, 7)],
    });

const NOW = new Date('2026-12-07T06:00:00Z');
const STALE = new Date('2026-12-07T05:58:00Z');

describe.skipIf(adminUrl === undefined)('DailyQualityReportRepository', () => {
    const dbName = `daily_qr_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repository: DailyQualityReportRepository;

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
        repository = new DailyQualityReportRepository(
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
        await client.query('DELETE FROM vocal_ai_quality_reports');
    });

    it('stores the report with departments and returns the saved state', async () => {
        const saved = await repository.createIfAbsent(makeReport(7));

        expect(saved.period.reportDate).toBe('2026-12-07');
        expect(saved.period.reportMonth).toBe('2026-12-01');
        expect(saved.period.from).toEqual(new Date('2026-12-01T00:00:00+03:00'));
        expect(saved.period.to).toEqual(new Date('2026-12-07T09:00:00+03:00'));
        expect(saved.projectId).toBe('515');
        expect(saved.company.tenths).toBe(763);
        expect(saved.companyCalls).toBe(12);
        expect(saved.status).toBe('pending');
        expect(saved.departments.map((d) => [d.department.key, d.score.tenths, d.calls])).toEqual([
            ['10', 822, 5],
            ['12', 684, 7],
        ]);
        expect(saved.departments[0].department.label).toBe('10');
    });

    it('deleteBetween удаляет отчёты за даты включительно вместе с отделами и возвращает число', async () => {
        for (const day of [7, 8, 9, 10]) await repository.createIfAbsent(makeReport(day));

        const deleted = await repository.deleteBetween('2026-12-08', '2026-12-09');

        expect(deleted).toBe(2);
        expect(await repository.find('2026-12-08')).toBeNull();
        expect(await repository.find('2026-12-09')).toBeNull();
        expect(await repository.find('2026-12-07')).not.toBeNull();
        expect(await repository.find('2026-12-10')).not.toBeNull();
        const { rows } = await client.query(
            `SELECT count(*)::int AS n FROM vocal_ai_quality_report_departments
             WHERE report_date BETWEEN '2026-12-08' AND '2026-12-09'`,
        );
        expect(rows[0]).toEqual({ n: 0 });
    });

    it('keeps the first report on a repeated createIfAbsent', async () => {
        await repository.createIfAbsent(makeReport(7, 76.3));

        const second = await repository.createIfAbsent(makeReport(7, 50));

        expect(second.company.tenths).toBe(763);
        const { rows } = await client.query('SELECT 1 FROM vocal_ai_quality_reports');
        expect(rows).toHaveLength(1);
        const deps = await client.query('SELECT 1 FROM vocal_ai_quality_report_departments');
        expect(deps.rows).toHaveLength(2);
    });

    it('stores nothing when departments insertion fails (single transaction)', async () => {
        const report = DailyQualityReport.create({
            period: ReportPeriod.forFormation(new Date('2026-12-07T09:00:00+03:00')),
            projectId: '515',
            company: QualityScore.fromPercent(70),
            companyCalls: 1,
            departments: [dept('10', 70, Number.NaN)],
        });

        await expect(repository.createIfAbsent(report)).rejects.toThrow();

        const { rows } = await client.query('SELECT 1 FROM vocal_ai_quality_reports');
        expect(rows).toHaveLength(0);
    });

    it('find returns null for an unknown date and the report for a known one', async () => {
        expect(await repository.find('2026-12-07')).toBeNull();
        await repository.createIfAbsent(makeReport(7));
        expect((await repository.find('2026-12-07'))?.company.tenths).toBe(763);
    });

    it('restores the 1st-of-month report with the previous month period', async () => {
        const first = DailyQualityReport.create({
            period: ReportPeriod.forFormation(new Date('2027-01-01T09:00:00+03:00')),
            projectId: '515',
            company: QualityScore.fromPercent(70),
            companyCalls: 1,
            departments: [],
        });
        await repository.createIfAbsent(first);

        const found = await repository.find('2027-01-01');

        expect(found?.period.reportMonth).toBe('2026-12-01');
        expect(found?.period.from).toEqual(new Date('2026-12-01T00:00:00+03:00'));
        expect(found?.period.to).toEqual(new Date('2027-01-01T00:00:00+03:00'));
    });

    describe('findBaseline', () => {
        it('returns the latest report of the same month strictly before the date', async () => {
            await repository.createIfAbsent(makeReport(3, 70));
            await repository.createIfAbsent(makeReport(5, 72));
            await repository.createIfAbsent(makeReport(7, 74));

            const baseline = await repository.findBaseline('2026-12-01', '2026-12-07');

            expect(baseline?.period.reportDate).toBe('2026-12-05');
            expect(baseline?.company.tenths).toBe(720);
            expect(baseline?.departments).toHaveLength(2);
        });

        it('returns null when there is no earlier report in the month', async () => {
            await repository.createIfAbsent(makeReport(7));
            expect(await repository.findBaseline('2026-12-01', '2026-12-07')).toBeNull();
        });

        it('ignores reports of other months and does not depend on status', async () => {
            const nov = DailyQualityReport.create({
                period: ReportPeriod.forFormation(new Date('2026-11-20T09:00:00+03:00')),
                projectId: '515',
                company: QualityScore.fromPercent(60),
                companyCalls: 1,
                departments: [],
            });
            await repository.createIfAbsent(nov);
            await repository.createIfAbsent(makeReport(4));
            await client.query(
                `UPDATE vocal_ai_quality_reports SET status='failed', failure_reason='x' WHERE report_date='2026-12-04'`,
            );

            const baseline = await repository.findBaseline('2026-12-01', '2026-12-07');

            expect(baseline?.period.reportDate).toBe('2026-12-04');
            expect(baseline?.status).toBe('failed');
        });
    });

    describe('reserve', () => {
        it('moves pending to sending and sets reserved_at', async () => {
            await repository.createIfAbsent(makeReport(7));

            const reserved = await repository.reserve('2026-12-07', NOW, STALE);

            expect(reserved?.status).toBe('sending');
            expect(reserved?.reservedAt).toEqual(NOW);
        });

        it('returns null for an unknown date', async () => {
            expect(await repository.reserve('2026-12-07', NOW, STALE)).toBeNull();
        });

        it.each(['sent', 'failed', 'skipped'])('returns null for status %s', async (status) => {
            await repository.createIfAbsent(makeReport(7));
            await client.query(`UPDATE vocal_ai_quality_reports SET status = $1`, [status]);

            expect(await repository.reserve('2026-12-07', NOW, STALE)).toBeNull();
        });

        it('returns null for a fresh sending reservation', async () => {
            await repository.createIfAbsent(makeReport(7));
            await repository.reserve('2026-12-07', new Date('2026-12-07T05:59:00Z'), STALE);

            expect(await repository.reserve('2026-12-07', NOW, STALE)).toBeNull();
        });

        it('takes over a stale sending reservation', async () => {
            await repository.createIfAbsent(makeReport(7));
            await repository.reserve('2026-12-07', new Date('2026-12-07T05:00:00Z'), STALE);

            const reserved = await repository.reserve('2026-12-07', NOW, STALE);

            expect(reserved?.status).toBe('sending');
            expect(reserved?.reservedAt).toEqual(NOW);
        });

        it('lets exactly one of two parallel reserves succeed', async () => {
            await repository.createIfAbsent(makeReport(7));

            const results = await Promise.all([
                repository.reserve('2026-12-07', NOW, STALE),
                repository.reserve('2026-12-07', NOW, STALE),
            ]);

            expect(results.filter((r) => r !== null)).toHaveLength(1);
        });
    });

    describe('save', () => {
        it('persists a sent report with sentAt and messageId', async () => {
            await repository.createIfAbsent(makeReport(7));
            const report = await repository.reserve('2026-12-07', NOW, STALE);
            const sentAt = new Date('2026-12-07T06:00:05Z');
            report?.markSent(sentAt, 9007199254740993n);
            if (report) await repository.save(report);

            const found = await repository.find('2026-12-07');

            expect(found?.status).toBe('sent');
            expect(found?.sentAt).toEqual(sentAt);
            expect(found?.messageId).toBe(9007199254740993n);
            expect(found?.failureReason).toBeNull();
        });

        it('persists a failed report with the reason', async () => {
            await repository.createIfAbsent(makeReport(7));
            const report = await repository.reserve('2026-12-07', NOW, STALE);
            report?.fail('chat_unavailable');
            if (report) await repository.save(report);

            const found = await repository.find('2026-12-07');

            expect(found?.status).toBe('failed');
            expect(found?.failureReason).toBe('chat_unavailable');
        });

        it('persists a release for retry as pending without reserved_at', async () => {
            await repository.createIfAbsent(makeReport(7));
            const report = await repository.reserve('2026-12-07', NOW, STALE);
            report?.releaseForRetry();
            if (report) await repository.save(report);

            const found = await repository.find('2026-12-07');

            expect(found?.status).toBe('pending');
            expect(found?.reservedAt).toBeNull();
        });

        it('persists a skipped report', async () => {
            const report = await repository.createIfAbsent(makeReport(7));
            report.skip('not_configured');
            await repository.save(report);

            const found = await repository.find('2026-12-07');

            expect(found?.status).toBe('skipped');
            expect(found?.failureReason).toBe('not_configured');
        });
    });
});
