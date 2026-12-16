import { ArgumentInvalidError } from '../../../../shared/errors';
import type { UnlinkedEmployee } from '../analytics/unlinked-employees';
import { QualityReportTransitionError } from '../errors';
import type { QualityReportStatus } from '../quality-report/daily-quality-report';
import type { ReportPeriod } from '../quality-report/report-period';
import type { EmployeeDayResult } from './employee-day-result';
import type { ReportDay } from './report-day';
import type { ReportDepartment } from './report-department';

export interface PersonalQualityReportProps {
    reportDate: string;
    department: ReportDepartment;
    headUserId: string;
    period: ReportPeriod;
    day: ReportDay;
    employees: readonly EmployeeDayResult[];
    unlinked: readonly UnlinkedEmployee[];
    /** Готовые HTML-части сообщения; пусты только при отсутствии сотрудников. */
    parts: readonly string[];
}

export interface PersonalQualityReportState extends PersonalQualityReportProps {
    status: QualityReportStatus;
    sentParts: number;
    messageIds: readonly bigint[];
    failureReason: string | null;
    reservedAt: Date | null;
    sentAt: Date | null;
}

const NO_CALLS = 'no_calls';

export const compareEmployees = (a: EmployeeDayResult, b: EmployeeDayResult): number =>
    b.score.tenths - a.score.tenths || a.fullName.localeCompare(b.fullName, 'ru');

const sortEmployees = (employees: readonly EmployeeDayResult[]): EmployeeDayResult[] => {
    const keys = new Set<string>();
    for (const e of employees) {
        if (keys.has(e.employeeKey)) {
            throw new ArgumentInvalidError(`Повторяющийся ключ сотрудника: ${e.employeeKey}`);
        }
        keys.add(e.employeeKey);
    }
    return [...employees].sort(compareEmployees);
};

const validate = (state: PersonalQualityReportState): void => {
    const noEmployees = state.employees.length === 0;
    if (noEmployees !== (state.parts.length === 0)) {
        throw new ArgumentInvalidError(
            'Части сообщения пусты тогда и только тогда, когда нет сотрудников',
        );
    }
    if (state.sentParts < 0 || state.sentParts > state.parts.length) {
        throw new ArgumentInvalidError('sentParts должен быть в пределах 0..parts.length');
    }
    if (state.messageIds.length !== state.sentParts) {
        throw new ArgumentInvalidError('Число messageIds должно совпадать с sentParts');
    }
};

/** Личный отчёт отдела за дату: сотрудники, готовый текст по частям и состояние доставки. */
export class PersonalQualityReport {
    private constructor(private state: PersonalQualityReportState) {}

    static create(props: PersonalQualityReportProps): PersonalQualityReport {
        const employees = sortEmployees(props.employees);
        const noCalls = employees.length === 0;
        const state: PersonalQualityReportState = {
            ...props,
            employees,
            status: noCalls ? 'skipped' : 'pending',
            sentParts: 0,
            messageIds: [],
            failureReason: noCalls ? NO_CALLS : null,
            reservedAt: null,
            sentAt: null,
        };
        validate(state);
        return new PersonalQualityReport(state);
    }

    static restore(state: PersonalQualityReportState): PersonalQualityReport {
        const restored = { ...state, employees: sortEmployees(state.employees) };
        validate(restored);
        return new PersonalQualityReport(restored);
    }

    snapshot(): PersonalQualityReportState {
        return { ...this.state };
    }

    get reportDate(): string {
        return this.state.reportDate;
    }
    get department(): ReportDepartment {
        return this.state.department;
    }
    get headUserId(): string {
        return this.state.headUserId;
    }
    get period(): ReportPeriod {
        return this.state.period;
    }
    get day(): ReportDay {
        return this.state.day;
    }
    get employees(): readonly EmployeeDayResult[] {
        return this.state.employees;
    }
    get unlinked(): readonly UnlinkedEmployee[] {
        return this.state.unlinked;
    }
    get parts(): readonly string[] {
        return this.state.parts;
    }
    get status(): QualityReportStatus {
        return this.state.status;
    }
    get sentParts(): number {
        return this.state.sentParts;
    }
    get messageIds(): readonly bigint[] {
        return this.state.messageIds;
    }
    get failureReason(): string | null {
        return this.state.failureReason;
    }
    get reservedAt(): Date | null {
        return this.state.reservedAt;
    }
    get sentAt(): Date | null {
        return this.state.sentAt;
    }

    /** pending -> sending. */
    reserve(now: Date): void {
        this.require('reserve', ['pending']);
        this.state = { ...this.state, status: 'sending', reservedAt: now };
    }

    /** Часть отправлена: продвигает sentParts (sending). */
    markPartSent(messageId: bigint): void {
        this.require('markPartSent', ['sending']);
        if (typeof messageId !== 'bigint') {
            throw new ArgumentInvalidError('messageId обязателен для отправленной части');
        }
        if (this.state.sentParts >= this.state.parts.length) {
            throw new QualityReportTransitionError('Все части уже отправлены');
        }
        this.state = {
            ...this.state,
            sentParts: this.state.sentParts + 1,
            messageIds: [...this.state.messageIds, messageId],
        };
    }

    /** sending -> pending: временный сбой, sentParts сохраняется. */
    releaseForRetry(): void {
        this.require('releaseForRetry', ['sending']);
        this.state = { ...this.state, status: 'pending', reservedAt: null };
    }

    /** sending -> sent, только когда отправлены все части. */
    markSent(sentAt: Date): void {
        this.require('markSent', ['sending']);
        if (this.state.sentParts !== this.state.parts.length) {
            throw new QualityReportTransitionError('Отправлены не все части отчёта');
        }
        this.state = { ...this.state, status: 'sent', sentAt, failureReason: null };
    }

    /** sending -> failed. */
    markFailed(reason: string): void {
        this.require('markFailed', ['sending']);
        this.state = { ...this.state, status: 'failed', failureReason: this.reason(reason) };
    }

    /** pending -> skipped. */
    skip(reason: string): void {
        this.require('skip', ['pending']);
        this.state = { ...this.state, status: 'skipped', failureReason: this.reason(reason) };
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
