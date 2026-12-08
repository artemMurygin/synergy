import { describe, expect, it } from 'vitest';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { QualityReportTransitionError } from '../../../domain/errors';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';

const fieldDept = (raw: string): SalesDepartment => {
    const d = SalesDepartment.fromFieldValue(raw);
    if (!d) throw new Error('empty department');
    return d;
};

const dep = (raw: string, percent: number, calls = 10): DepartmentScore =>
    DepartmentScore.create(fieldDept(raw), QualityScore.fromPercent(percent), calls);

const period = ReportPeriod.forFormation(new Date('2026-12-07T06:00:00Z'));

const make = (
    departments: DepartmentScore[] = [dep('10', 80), dep('12', 68)],
): DailyQualityReport =>
    DailyQualityReport.create({
        period,
        projectId: '515',
        company: QualityScore.fromPercent(76.3),
        companyCalls: 100,
        departments,
    });

describe('DailyQualityReport', () => {
    describe('create', () => {
        it('создаёт pending-отчёт без отправки', () => {
            const r = make();
            expect(r.status).toBe('pending');
            expect(r.projectId).toBe('515');
            expect(r.companyCalls).toBe(100);
            expect(r.period).toBe(period);
            expect(r.sentAt).toBeNull();
            expect(r.messageId).toBeNull();
            expect(r.failureReason).toBeNull();
            expect(r.reservedAt).toBeNull();
        });

        it('сортирует отделы по убыванию оценки, при равенстве по названию', () => {
            const r = make([dep('12', 68), dep('Б', 80), dep('А', 80), dep('10', 90)]);
            expect(r.departments.map((d) => d.department.key)).toEqual(['10', 'А', 'Б', '12']);
        });

        it('отклоняет повторяющиеся ключи отделов', () => {
            expect(() => make([dep('10', 80), dep('10', 70)])).toThrow();
        });
    });

    describe('restore', () => {
        it('восстанавливает состояние из хранилища как есть', () => {
            const sentAt = new Date('2026-12-07T06:01:00Z');
            const r = DailyQualityReport.restore({
                period,
                projectId: '515',
                company: QualityScore.fromPercent(70),
                companyCalls: 5,
                departments: [dep('10', 80), dep('12', 68)],
                status: 'sent',
                reservedAt: new Date('2026-12-07T06:00:30Z'),
                sentAt,
                messageId: 42n,
                failureReason: null,
            });
            expect(r.status).toBe('sent');
            expect(r.messageId).toBe(42n);
            expect(r.sentAt).toBe(sentAt);
            expect(r.departments).toHaveLength(2);
        });
    });

    describe('переходы', () => {
        const reserve = (r: DailyQualityReport, at = new Date('2026-12-07T06:00:00Z')): void => {
            r.reserve(at);
        };

        it('pending -> sending фиксирует reservedAt', () => {
            const r = make();
            const at = new Date('2026-12-07T06:00:00Z');
            reserve(r, at);
            expect(r.status).toBe('sending');
            expect(r.reservedAt).toBe(at);
        });

        it('sending -> sent с sentAt и messageId', () => {
            const r = make();
            reserve(r);
            const at = new Date('2026-12-07T06:00:05Z');
            r.markSent(at, 7n);
            expect(r.status).toBe('sent');
            expect(r.sentAt).toBe(at);
            expect(r.messageId).toBe(7n);
        });

        it('sending -> failed с причиной', () => {
            const r = make();
            reserve(r);
            r.fail('chat_unavailable');
            expect(r.status).toBe('failed');
            expect(r.failureReason).toBe('chat_unavailable');
        });

        it('pending -> skipped с причиной', () => {
            const r = make();
            r.skip('not_configured');
            expect(r.status).toBe('skipped');
            expect(r.failureReason).toBe('not_configured');
        });

        it('sending -> pending (releaseForRetry)', () => {
            const r = make();
            reserve(r);
            r.releaseForRetry();
            expect(r.status).toBe('pending');
            expect(r.reservedAt).toBeNull();
        });

        it('markSent требует sentAt и messageId', () => {
            const r = make();
            reserve(r);
            expect(() => {
                r.markSent(undefined as unknown as Date, 1n);
            }).toThrow();
            expect(() => {
                r.markSent(new Date(), undefined as unknown as bigint);
            }).toThrow();
            expect(r.status).toBe('sending');
        });

        it('fail и skip требуют непустую причину', () => {
            const r = make();
            expect(() => {
                r.skip('');
            }).toThrow();
            reserve(r);
            expect(() => {
                r.fail('  ');
            }).toThrow();
            expect(r.status).toBe('sending');
        });

        it('из sent, failed, skipped переходов нет', () => {
            const sent = make();
            reserve(sent);
            sent.markSent(new Date(), 1n);
            const failed = make();
            reserve(failed);
            failed.fail('x');
            const skipped = make();
            skipped.skip('y');

            for (const r of [sent, failed, skipped]) {
                expect(() => {
                    r.reserve(new Date());
                }).toThrow(QualityReportTransitionError);
                expect(() => {
                    r.markSent(new Date(), 1n);
                }).toThrow(QualityReportTransitionError);
                expect(() => {
                    r.fail('z');
                }).toThrow(QualityReportTransitionError);
                expect(() => {
                    r.skip('z');
                }).toThrow(QualityReportTransitionError);
                expect(() => {
                    r.releaseForRetry();
                }).toThrow(QualityReportTransitionError);
            }
        });

        it('недопустимые переходы из pending: markSent, fail, releaseForRetry', () => {
            const r = make();
            expect(() => {
                r.markSent(new Date(), 1n);
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.fail('x');
            }).toThrow(QualityReportTransitionError);
            expect(() => {
                r.releaseForRetry();
            }).toThrow(QualityReportTransitionError);
        });
    });
});
