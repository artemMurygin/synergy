import { describe, expect, it } from 'vitest';
import { compareWithBaseline } from '../../../domain/quality-report/compare-with-baseline';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';

const fieldDept = (raw: string): SalesDepartment => {
    const d = SalesDepartment.fromFieldValue(raw);
    if (!d) throw new Error('empty department');
    return d;
};

const report = (company: number, deps: [string, number][]): DailyQualityReport =>
    DailyQualityReport.create({
        period: ReportPeriod.forFormation(new Date('2026-12-07T06:00:00Z')),
        projectId: '515',
        company: QualityScore.fromPercent(company),
        companyCalls: 10,
        departments: deps.map(([k, p]) =>
            DepartmentScore.create(fieldDept(k), QualityScore.fromPercent(p), 5),
        ),
    });

describe('compareWithBaseline', () => {
    it('считает изменения в десятых по ключу отдела', () => {
        const current = report(76.3, [
            ['10', 82.2],
            ['12', 68.4],
        ]);
        const baseline = report(74.9, [
            ['12', 73.1],
            ['10', 78.1],
        ]);
        const c = compareWithBaseline(current, baseline);
        expect(c.companyDelta).toBe(14);
        expect(c.deltaByKey.get('10')).toBe(41);
        expect(c.deltaByKey.get('12')).toBe(-47);
    });

    it('без базы: null везде', () => {
        const current = report(76.3, [['10', 82.2]]);
        const c = compareWithBaseline(current, null);
        expect(c.companyDelta).toBeNull();
        expect(c.deltaByKey.get('10') ?? null).toBeNull();
    });

    it('отдела нет в базе: null для него', () => {
        const current = report(70, [
            ['10', 80],
            ['13', 60],
        ]);
        const baseline = report(70, [['10', 79]]);
        const c = compareWithBaseline(current, baseline);
        expect(c.companyDelta).toBe(0);
        expect(c.deltaByKey.get('10')).toBe(10);
        expect(c.deltaByKey.get('13') ?? null).toBeNull();
    });
});
