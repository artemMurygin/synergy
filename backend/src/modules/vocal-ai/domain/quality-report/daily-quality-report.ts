import { ArgumentInvalidError } from '../../../../shared/errors';
import { QualityReportTransitionError } from '../errors';
import type { DepartmentScore } from './department-score';
import type { QualityScore } from './quality-score';
import type { ReportPeriod } from './report-period';

export type QualityReportStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface DailyQualityReportProps {
    period: ReportPeriod;
    projectId: string;
    company: QualityScore;
    companyCalls: number;
    departments: readonly DepartmentScore[];
}

export interface DailyQualityReportState extends DailyQualityReportProps {
    status: QualityReportStatus;
    reservedAt: Date | null;
    sentAt: Date | null;
    messageId: bigint | null;
    failureReason: string | null;
}

const compareDepartments = (a: DepartmentScore, b: DepartmentScore): number =>
    b.score.tenths - a.score.tenths || a.department.label.localeCompare(b.department.label, 'ru');

const sortDepartments = (departments: readonly DepartmentScore[]): DepartmentScore[] => {
    const keys = new Set<string>();
    for (const d of departments) {
        if (keys.has(d.department.key)) {
            throw new ArgumentInvalidError(`Повторяющийся ключ отдела: ${d.department.key}`);
        }
        keys.add(d.department.key);
    }
    return [...departments].sort(compareDepartments);
};

/** Результат ежедневного отчёта качества за дату формирования и состояние его доставки. */
export class DailyQualityReport {
    private constructor(private state: DailyQualityReportState) {}

    static create(props: DailyQualityReportProps): DailyQualityReport {
        return new DailyQualityReport({
            ...props,
            departments: sortDepartments(props.departments),
            status: 'pending',
            reservedAt: null,
            sentAt: null,
            messageId: null,
            failureReason: null,
        });
    }

    static restore(state: DailyQualityReportState): DailyQualityReport {
        return new DailyQualityReport({
            ...state,
            departments: sortDepartments(state.departments),
        });
    }

    get period(): ReportPeriod {
        return this.state.period;
    }
    get projectId(): string {
        return this.state.projectId;
    }
    get company(): QualityScore {
        return this.state.company;
    }
    get companyCalls(): number {
        return this.state.companyCalls;
    }
    get departments(): readonly DepartmentScore[] {
        return this.state.departments;
    }
    get status(): QualityReportStatus {
        return this.state.status;
    }
    get reservedAt(): Date | null {
        return this.state.reservedAt;
    }
    get sentAt(): Date | null {
        return this.state.sentAt;
    }
    get messageId(): bigint | null {
        return this.state.messageId;
    }
    get failureReason(): string | null {
        return this.state.failureReason;
    }

    /** pending -> sending. */
    reserve(now: Date): void {
        this.require('reserve', ['pending']);
        this.state = { ...this.state, status: 'sending', reservedAt: now };
    }

    /** sending -> sent. */
    markSent(sentAt: Date, messageId: bigint): void {
        this.require('markSent', ['sending']);
        if (!(sentAt instanceof Date))
            throw new ArgumentInvalidError('sentAt обязателен для статуса sent');
        if (typeof messageId !== 'bigint')
            throw new ArgumentInvalidError('messageId обязателен для статуса sent');
        this.state = { ...this.state, status: 'sent', sentAt, messageId, failureReason: null };
    }

    /** sending -> failed. */
    fail(reason: string): void {
        this.require('fail', ['sending']);
        this.state = { ...this.state, status: 'failed', failureReason: this.reason(reason) };
    }

    /** pending -> skipped. */
    skip(reason: string): void {
        this.require('skip', ['pending']);
        this.state = { ...this.state, status: 'skipped', failureReason: this.reason(reason) };
    }

    /** sending -> pending: временный сбой, отправку повторит следующая попытка. */
    releaseForRetry(): void {
        this.require('releaseForRetry', ['sending']);
        this.state = { ...this.state, status: 'pending', reservedAt: null };
    }

    private reason(reason: string): string {
        if (typeof reason !== 'string' || reason.trim() === '') {
            throw new ArgumentInvalidError('Причина обязательна для статусов failed и skipped');
        }
        return reason;
    }

    private require(action: string, allowed: readonly QualityReportStatus[]): void {
        if (!allowed.includes(this.state.status)) {
            throw new QualityReportTransitionError(
                `Недопустимый переход ${action} из статуса ${this.state.status}`,
            );
        }
    }
}
