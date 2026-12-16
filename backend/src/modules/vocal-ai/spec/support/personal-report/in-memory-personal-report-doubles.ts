/* eslint-disable @typescript-eslint/require-await -- in-memory doubles implement async ports */
import { vi } from 'vitest';
import type {
    MistakePhrasingInput,
    MistakePhrasingPort,
    PhrasedMistakes,
} from '../../../application/personal-report/mistake-phrasing.port';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import {
    OrgSnapshot,
    type OrgDepartment,
    type OrgEmployee,
} from '../../../domain/analytics/org-snapshot';
import type { CallAnalyticsQueryPort } from '../../../domain/ports/call-analytics-query.port';
import type {
    EmployeeMistakeRow,
    EmployeeMistakesQueryPort,
} from '../../../domain/ports/employee-mistakes-query.port';
import type {
    EmployeeScoreQueryPort,
    EmployeeScoreRow,
    TimeRange,
} from '../../../domain/ports/employee-score-query.port';
import type { OrgStructurePort } from '../../../domain/ports/org-structure.port';
import type {
    EmployeeBaselineSnapshot,
    PersonalReportRepositoryPort,
} from '../../../domain/ports/personal-report-repository.port';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import type {
    TelegramRecipient,
    TelegramRecipientLookupPort,
} from '../../../../telegram/contracts/telegram-recipient-lookup';

export {
    FakeGroupChatMessenger,
    FixedClock,
} from '../quality-report/in-memory-quality-report-doubles';

const copy = (r: PersonalQualityReport): PersonalQualityReport =>
    PersonalQualityReport.restore(r.snapshot());

const keyOf = (reportDate: string, departmentId: string): string => `${reportDate}|${departmentId}`;

export class InMemoryPersonalReportRepository implements PersonalReportRepositoryPort {
    readonly rows = new Map<string, PersonalQualityReport>();
    /** Сколько ближайших вызовов save() завершатся ошибкой. */
    failSaves = 0;
    saveCalls = 0;
    createCalls = 0;

    seed(report: PersonalQualityReport): void {
        this.rows.set(keyOf(report.reportDate, report.department.id), copy(report));
    }

    async createIfAbsent(report: PersonalQualityReport): Promise<PersonalQualityReport> {
        this.createCalls += 1;
        const key = keyOf(report.reportDate, report.department.id);
        const existing = this.rows.get(key);
        if (existing !== undefined) return copy(existing);
        this.rows.set(key, copy(report));
        return copy(report);
    }

    async find(reportDate: string, departmentId: string): Promise<PersonalQualityReport | null> {
        const r = this.rows.get(keyOf(reportDate, departmentId));
        return r ? copy(r) : null;
    }

    async findBaselines(
        employeeKeys: readonly string[],
        reportMonth: string,
        beforeDate: string,
    ): Promise<Map<string, EmployeeBaselineSnapshot>> {
        const result = new Map<string, EmployeeBaselineSnapshot>();
        const candidates = [...this.rows.values()]
            .filter((r) => r.period.reportMonth === reportMonth && r.reportDate < beforeDate)
            .sort((a, b) => a.reportDate.localeCompare(b.reportDate));
        for (const report of candidates) {
            for (const e of report.employees) {
                if (employeeKeys.includes(e.employeeKey)) {
                    result.set(e.employeeKey, { date: report.reportDate, score: e.score });
                }
            }
        }
        return result;
    }

    async reserve(
        reportDate: string,
        departmentId: string,
        now: Date,
        staleBefore: Date,
    ): Promise<PersonalQualityReport | null> {
        const key = keyOf(reportDate, departmentId);
        const r = this.rows.get(key);
        if (!r) return null;
        const stale = r.status === 'sending' && r.reservedAt !== null && r.reservedAt < staleBefore;
        if (r.status !== 'pending' && !stale) return null;
        const next = copy(r);
        if (stale) next.releaseForRetry();
        next.reserve(now);
        this.rows.set(key, copy(next));
        return next;
    }

    async save(report: PersonalQualityReport): Promise<void> {
        this.saveCalls += 1;
        if (this.failSaves > 0) {
            this.failSaves -= 1;
            throw new Error('save failed');
        }
        this.rows.set(keyOf(report.reportDate, report.department.id), copy(report));
    }

    async deleteBetween(from: string, to: string, departmentId?: string): Promise<number> {
        let deleted = 0;
        for (const [key, r] of [...this.rows]) {
            const inRange = r.reportDate >= from && r.reportDate <= to;
            if (inRange && (departmentId === undefined || r.department.id === departmentId)) {
                this.rows.delete(key);
                deleted += 1;
            }
        }
        return deleted;
    }
}

export class FakeOrgStructure implements OrgStructurePort {
    constructor(public snap: OrgSnapshot) {}
    async snapshot(): Promise<OrgSnapshot> {
        return this.snap;
    }
}

export const makeOrgSnapshot = (
    departments: OrgDepartment[],
    employees: OrgEmployee[],
): OrgSnapshot => OrgSnapshot.create({ departments, employees });

export class FakeEmployeeScoreQuery implements EmployeeScoreQueryPort {
    rows: EmployeeScoreRow[] = [];
    readonly calls: {
        projectId: string;
        groupId: string;
        emails: readonly string[];
        period: TimeRange;
        day: TimeRange;
    }[] = [];

    async scoresForPeriod(
        projectId: string,
        groupId: string,
        emails: readonly string[],
        period: TimeRange,
        day: TimeRange,
    ): Promise<EmployeeScoreRow[]> {
        this.calls.push({ projectId, groupId, emails, period, day });
        return this.rows.filter((r) => emails.includes(r.employeeKey));
    }
}

export class FakeEmployeeMistakesQuery implements EmployeeMistakesQueryPort {
    rows: EmployeeMistakeRow[] = [];
    readonly calls: { emails: readonly string[]; maxReasons: number; reasonMaxChars: number }[] =
        [];

    async mistakesForDay(
        _projectId: string,
        _groupId: string,
        emails: readonly string[],
        _day: TimeRange,
        maxReasons: number,
        reasonMaxChars: number,
    ): Promise<EmployeeMistakeRow[]> {
        this.calls.push({ emails, maxReasons, reasonMaxChars });
        return this.rows.filter((r) => emails.includes(r.employeeKey));
    }
}

/** Заменяет `knownEmployeeKeys` аналитики: ключи, которые «есть в звонках» проекта. */
export class FakeKnownEmployeeKeys implements Pick<CallAnalyticsQueryPort, 'knownEmployeeKeys'> {
    known = new Set<string>();
    readonly calls: { keys: readonly string[]; projectId: string | undefined }[] = [];

    async knownEmployeeKeys(keys: readonly string[], projectId?: string): Promise<string[]> {
        this.calls.push({ keys, projectId });
        return keys.filter((k) => this.known.has(k));
    }
}

export class FakeMistakePhrasing implements MistakePhrasingPort {
    /** Ответ по умолчанию: формулировка «текст <criterionId>» на каждый критерий. */
    handler: (input: MistakePhrasingInput) => Promise<PhrasedMistakes> | PhrasedMistakes = (
        input,
    ) => ({
        items: input.items.map((i) => ({
            criterionId: i.criterionId,
            text: `текст ${i.criterionId}`,
        })),
    });
    readonly inputs: MistakePhrasingInput[] = [];
    inFlight = 0;
    maxInFlight = 0;
    /** Пауза внутри вызова (мс), чтобы проверять параллельность. */
    delayMs = 0;

    phrase = vi.fn(async (input: MistakePhrasingInput): Promise<PhrasedMistakes> => {
        this.inputs.push(input);
        this.inFlight += 1;
        this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
        try {
            if (this.delayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, this.delayMs));
            }
            return await this.handler(input);
        } finally {
            this.inFlight -= 1;
        }
    });
}

export class FakeTelegramRecipientLookup implements TelegramRecipientLookupPort {
    links = new Map<string, TelegramRecipient>();
    async findByUserId(userId: string): Promise<TelegramRecipient | null> {
        return this.links.get(userId) ?? null;
    }
}

export const makePersonalReportSettings = (
    overrides: Partial<PersonalReportSettingsPort> = {},
): PersonalReportSettingsPort => ({
    projectId: '515',
    mainMetricGroupId: '2462',
    targetPercent: 90,
    stableDeltaPercent: 0.5,
    reservationMs: 120_000,
    attempts: 5,
    backoffMs: 60_000,
    cron: '0 9 * * *',
    isBotConfigured: true,
    maxMistakes: 3,
    maxReasonsPerMistake: 5,
    reasonMaxChars: 400,
    mistakeTextMaxChars: 120,
    messageMaxChars: 3900,
    llm: { model: 'test-model', timeoutMs: 30_000, concurrency: 4, enabled: true },
    recipientUserIds: new Set(['head-1']),
    testChatId: -100n,
    ...overrides,
});

export const makeLogger = (): {
    setContext: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
} => ({
    setContext: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
});
