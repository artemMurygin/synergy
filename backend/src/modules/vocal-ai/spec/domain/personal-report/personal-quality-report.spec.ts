import { describe, expect, it } from 'vitest';
import { QualityReportTransitionError } from '../../../domain/errors';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';

const FORMED_AT = new Date('2026-12-16T06:00:00Z');

const employee = (
    key: string,
    fullName: string,
    percent: number,
    baseline: { date: string; percent: number } | null = null,
): EmployeeDayResult =>
    EmployeeDayResult.create({
        employeeKey: key,
        fullName,
        score: QualityScore.fromPercent(percent),
        callsPeriod: 50,
        callsDay: 5,
        baseline: baseline
            ? { date: baseline.date, score: QualityScore.fromPercent(baseline.percent) }
            : null,
        mistakes: [],
        phrasing: 'none',
    });

const build = (
    employees: EmployeeDayResult[],
    parts: string[] = ['часть 1', 'часть 2'],
): PersonalQualityReport =>
    PersonalQualityReport.create({
        reportDate: ReportPeriod.forFormation(FORMED_AT).reportDate,
        department: ReportDepartment.create('d1', 'ОП 3'),
        headUserId: 'head-1',
        period: ReportPeriod.forFormation(FORMED_AT),
        day: ReportDay.forFormation(FORMED_AT),
        employees,
        unlinked: [],
        parts: employees.length === 0 ? [] : parts,
    });

const two = (): PersonalQualityReport =>
    build([employee('a@x', 'Иванова', 88.4), employee('b@x', 'Петров', 79.4)]);

describe('EmployeeDayResult', () => {
    it('deltaTenths — разность округлённых, null без базы', () => {
        const withBase = employee('a@x', 'А', 88.44, { date: '2026-12-12', percent: 87.16 });
        expect(withBase.deltaTenths).toBe(884 - 872);
        expect(employee('b@x', 'Б', 80).deltaTenths).toBeNull();
    });

    it('callsDay меньше 1 недопустим', () => {
        expect(() =>
            EmployeeDayResult.create({
                employeeKey: 'a@x',
                fullName: 'А',
                score: QualityScore.fromPercent(80),
                callsPeriod: 5,
                callsDay: 0,
                baseline: null,
                mistakes: [],
                phrasing: 'none',
            }),
        ).toThrow();
    });
});

describe('PersonalQualityReport', () => {
    it('сортирует по убыванию оценки, при равенстве по ФИО', () => {
        const report = build([
            employee('c@x', 'Яковлев', 80),
            employee('a@x', 'Сидоров', 90),
            employee('b@x', 'Андреев', 80),
        ]);
        expect(report.employees.map((e) => e.fullName)).toEqual(['Сидоров', 'Андреев', 'Яковлев']);
        expect(report.status).toBe('pending');
    });

    it('ключи сотрудников уникальны', () => {
        expect(() => build([employee('a@x', 'А', 80), employee('a@x', 'Б', 70)])).toThrow();
    });

    it('без сотрудников — skipped/no_calls с пустыми parts', () => {
        const report = build([]);
        expect(report.status).toBe('skipped');
        expect(report.failureReason).toBe('no_calls');
        expect(report.parts).toEqual([]);
    });

    it('restore восстанавливает состояние', () => {
        const report = two();
        report.reserve(new Date());
        report.markPartSent(10n);
        const restored = PersonalQualityReport.restore(report.snapshot());
        expect(restored.status).toBe('sending');
        expect(restored.sentParts).toBe(1);
        expect(restored.messageIds).toEqual([10n]);
    });

    it('успешная доставка по частям', () => {
        const report = two();
        const now = new Date('2026-12-16T06:00:05Z');
        report.reserve(now);
        expect(report.status).toBe('sending');
        expect(report.reservedAt).toEqual(now);
        report.markPartSent(1n);
        report.markPartSent(2n);
        report.markSent(now);
        expect(report.status).toBe('sent');
        expect(report.sentParts).toBe(2);
        expect(report.messageIds).toEqual([1n, 2n]);
        expect(report.sentAt).toEqual(now);
    });

    it('markPartSent не больше parts.length', () => {
        const report = build([employee('a@x', 'А', 80)], ['одна']);
        report.reserve(new Date());
        report.markPartSent(1n);
        expect(() => {
            report.markPartSent(2n);
        }).toThrow(QualityReportTransitionError);
    });

    it('markSent только при всех частях', () => {
        const report = two();
        report.reserve(new Date());
        report.markPartSent(1n);
        expect(() => {
            report.markSent(new Date());
        }).toThrow(QualityReportTransitionError);
    });

    it('releaseForRetry сохраняет sentParts и возвращает в pending', () => {
        const report = two();
        report.reserve(new Date());
        report.markPartSent(1n);
        report.releaseForRetry();
        expect(report.status).toBe('pending');
        expect(report.sentParts).toBe(1);
        expect(report.reservedAt).toBeNull();
        report.reserve(new Date());
        expect(report.status).toBe('sending');
    });

    it('markFailed и skip', () => {
        const failed = two();
        failed.reserve(new Date());
        failed.markFailed('boom');
        expect(failed.status).toBe('failed');
        expect(failed.failureReason).toBe('boom');

        const skipped = two();
        skipped.skip('not_linked');
        expect(skipped.status).toBe('skipped');
        expect(skipped.failureReason).toBe('not_linked');
    });

    it('из sent, failed, skipped переходов нет', () => {
        const sent = build([employee('a@x', 'А', 80)], ['одна']);
        sent.reserve(new Date());
        sent.markPartSent(1n);
        sent.markSent(new Date());
        const failed = two();
        failed.reserve(new Date());
        failed.markFailed('x');
        const skipped = two();
        skipped.skip('x');
        for (const r of [sent, failed, skipped]) {
            expect(() => {
                r.reserve(new Date());
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.skip('y');
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.markFailed('y');
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.markPartSent(5n);
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.releaseForRetry();
            }).toThrow(QualityReportTransitionError);
        }
    });
});
