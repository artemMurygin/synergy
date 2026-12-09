/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/only-throw-error, @typescript-eslint/strict-boolean-expressions -- in-memory doubles implement async ports */
import { vi } from 'vitest';
import type { QualityReportSettingsPort } from '../../../application/quality-report/quality-report-settings.port';
import type { ClockPort } from '../../../domain/ports/clock.port';
import type { DailyQualityReportRepositoryPort } from '../../../domain/ports/daily-quality-report-repository.port';
import type {
    QualityScoreQueryPort,
    QualityScoresForPeriod,
} from '../../../domain/ports/quality-score-query.port';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import type {
    GroupChatMessage,
    GroupChatMessengerPort,
    SentGroupChatMessage,
} from '../../../../telegram/contracts/group-chat-messenger';

const copy = (r: DailyQualityReport): DailyQualityReport =>
    DailyQualityReport.restore({
        period: r.period,
        projectId: r.projectId,
        company: r.company,
        companyCalls: r.companyCalls,
        departments: r.departments,
        status: r.status,
        reservedAt: r.reservedAt,
        sentAt: r.sentAt,
        messageId: r.messageId,
        failureReason: r.failureReason,
    });

export class InMemoryDailyQualityReportRepository implements DailyQualityReportRepositoryPort {
    readonly rows = new Map<string, DailyQualityReport>();
    /** Сколько ближайших вызовов save() завершатся ошибкой. */
    failSaves = 0;
    saveCalls = 0;

    seed(report: DailyQualityReport): void {
        this.rows.set(report.period.reportDate, copy(report));
    }

    async createIfAbsent(report: DailyQualityReport): Promise<DailyQualityReport> {
        const key = report.period.reportDate;
        const existing = this.rows.get(key);
        if (existing !== undefined) return copy(existing);
        this.rows.set(key, copy(report));
        return copy(report);
    }

    async deleteBetween(fromDate: string, toDate: string): Promise<number> {
        let deleted = 0;
        for (const key of [...this.rows.keys()]) {
            if (key >= fromDate && key <= toDate) {
                this.rows.delete(key);
                deleted += 1;
            }
        }
        return deleted;
    }

    async find(reportDate: string): Promise<DailyQualityReport | null> {
        const r = this.rows.get(reportDate);
        return r ? copy(r) : null;
    }

    async findBaseline(
        reportMonth: string,
        beforeDate: string,
    ): Promise<DailyQualityReport | null> {
        const candidates = [...this.rows.values()]
            .filter((r) => r.period.reportMonth === reportMonth && r.period.reportDate < beforeDate)
            .sort((a, b) => b.period.reportDate.localeCompare(a.period.reportDate));
        return candidates[0] ? copy(candidates[0]) : null;
    }

    async reserve(
        reportDate: string,
        now: Date,
        staleBefore: Date,
    ): Promise<DailyQualityReport | null> {
        const r = this.rows.get(reportDate);
        if (!r) return null;
        const stale = r.status === 'sending' && r.reservedAt !== null && r.reservedAt < staleBefore;
        if (r.status !== 'pending' && !stale) return null;
        const next = copy(r);
        if (stale) next.releaseForRetry();
        next.reserve(now);
        this.rows.set(reportDate, copy(next));
        return next;
    }

    async save(report: DailyQualityReport): Promise<void> {
        this.saveCalls += 1;
        if (this.failSaves > 0) {
            this.failSaves -= 1;
            throw new Error('save failed');
        }
        this.rows.set(report.period.reportDate, copy(report));
    }
}

export class FakeQualityScoreQuery implements QualityScoreQueryPort {
    result: QualityScoresForPeriod = { company: null, departments: [] };
    readonly calls: { projectId: string; metricGroupId: string; from: Date; to: Date }[] = [];

    async scoresForPeriod(
        projectId: string,
        metricGroupId: string,
        from: Date,
        to: Date,
    ): Promise<QualityScoresForPeriod> {
        this.calls.push({ projectId, metricGroupId, from, to });
        return this.result;
    }
}

export class FakeGroupChatMessenger implements GroupChatMessengerPort {
    readonly sent: GroupChatMessage[] = [];
    /** Ошибка для следующих отправок (бросается, пока не сброшена). */
    error: unknown = null;
    nextMessageId = 100n;

    send = vi.fn(async (message: GroupChatMessage): Promise<SentGroupChatMessage> => {
        if (this.error) throw this.error;
        this.sent.push(message);
        return { messageId: this.nextMessageId };
    });
}

export class FixedClock implements ClockPort {
    constructor(public current: Date) {}
    now(): Date {
        return this.current;
    }
}

export const makeQualityReportSettings = (
    overrides: Partial<QualityReportSettingsPort> = {},
): QualityReportSettingsPort => ({
    projectId: '515',
    mainMetricGroupId: '2462',
    chatId: -1001234567890n,
    isBotConfigured: true,
    targetPercent: 90,
    stableDeltaPercent: 0.5,
    reservationMs: 120_000,
    ...overrides,
});
