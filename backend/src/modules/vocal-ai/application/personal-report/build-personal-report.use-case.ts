import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { NotFoundError } from '../../../../shared/errors';
import type { UnlinkedEmployee } from '../../domain/analytics/unlinked-employees';
import {
    CALL_ANALYTICS_QUERY_PORT,
    type CallAnalyticsQueryPort,
} from '../../domain/ports/call-analytics-query.port';
import { EmployeeMistakesQueryPort } from '../../domain/ports/employee-mistakes-query.port';
import { EmployeeScoreQueryPort } from '../../domain/ports/employee-score-query.port';
import { ORG_STRUCTURE_PORT, type OrgStructurePort } from '../../domain/ports/org-structure.port';
import {
    PersonalReportRepositoryPort,
    type EmployeeBaselineSnapshot,
} from '../../domain/ports/personal-report-repository.port';
import type {
    PhrasingInputItem,
    PhrasingOutputItem,
} from '../../domain/personal-report/accept-phrasing';
import { acceptPhrasing } from '../../domain/personal-report/accept-phrasing';
import {
    EmployeeDayResult,
    type PhrasingSource,
} from '../../domain/personal-report/employee-day-result';
import { EmployeeMistake } from '../../domain/personal-report/employee-mistake';
import { formatPersonalReport } from '../../domain/personal-report/format-personal-report';
import {
    compareEmployees,
    PersonalQualityReport,
} from '../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../domain/personal-report/report-day';
import { ReportDepartment } from '../../domain/personal-report/report-department';
import { selectMistakes } from '../../domain/personal-report/select-mistakes';
import { QualityScore } from '../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../domain/quality-report/report-period';
import {
    MistakePhrasingNotConfiguredError,
    MistakePhrasingPort,
    type MistakePhrasingInput,
    type PhrasedMistakes,
} from './mistake-phrasing.port';
import { PersonalReportSettingsPort } from './personal-report-settings.port';

export interface BuildPersonalReportInput {
    readonly departmentId: string;
    readonly formedAt: Date;
    /** false — формулировки не запрашиваются (названия критериев). */
    readonly llm: boolean;
}

/** Отладка по сотруднику: что ушло в LLM (анонимно), что вернулось и что отброшено. */
export interface EmployeePhrasingDebug {
    readonly employee: string;
    readonly input: MistakePhrasingInput;
    readonly output: PhrasedMistakes | null;
    readonly rejected: readonly PhrasingOutputItem[];
    readonly error?: string;
}

export interface BuildPersonalReportResult {
    readonly report: PersonalQualityReport;
    readonly debug: readonly EmployeePhrasingDebug[];
}

interface Draft {
    readonly key: string;
    readonly fullName: string;
    readonly score: QualityScore;
    readonly callsPeriod: number;
    readonly callsDay: number;
    readonly mistakes: EmployeeMistake[];
    readonly reasons: ReadonlyMap<string, readonly string[]>;
}

const normalizeEmail = (email: string | null): string => (email ?? '').trim().toLowerCase();

/** Выполняет задачи не более чем по `limit` одновременно. */
const runLimited = async <T>(
    items: readonly T[],
    limit: number,
    task: (item: T) => Promise<void>,
): Promise<void> => {
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const item = items[next];
            next += 1;
            await task(item);
        }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
};

const withTimeout = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error(`LLM timeout after ${String(ms)} ms`));
        }, ms);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
};

/** Расчёт личного отчёта отдела за дату формирования. Ничего не сохраняет. */
@Injectable()
export class BuildPersonalReportUseCase {
    constructor(
        @Inject(ORG_STRUCTURE_PORT) private readonly org: OrgStructurePort,
        @Inject(CALL_ANALYTICS_QUERY_PORT)
        private readonly analytics: Pick<CallAnalyticsQueryPort, 'knownEmployeeKeys'>,
        private readonly scores: EmployeeScoreQueryPort,
        private readonly mistakes: EmployeeMistakesQueryPort,
        private readonly reports: PersonalReportRepositoryPort,
        private readonly phrasing: MistakePhrasingPort,
        private readonly settings: PersonalReportSettingsPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(BuildPersonalReportUseCase.name);
    }

    async execute(input: BuildPersonalReportInput): Promise<BuildPersonalReportResult> {
        const snapshot = await this.org.snapshot();
        const orgDepartment = snapshot.departments.find((d) => d.id === input.departmentId);
        if (orgDepartment === undefined) {
            throw new NotFoundError(`Отдел не найден: ${input.departmentId}`);
        }
        const department = ReportDepartment.create(orgDepartment.id, orgDepartment.name);
        const period = ReportPeriod.forFormation(input.formedAt);
        const day = ReportDay.forFormation(input.formedAt);
        const { projectId, mainMetricGroupId } = this.settings;

        const members = snapshot.employees.filter((e) => e.departmentId === input.departmentId);
        const emails = [
            ...new Set(members.map((m) => normalizeEmail(m.email)).filter((e) => e !== '')),
        ];
        const nameByKey = new Map<string, string>();
        for (const m of members) {
            const key = normalizeEmail(m.email);
            if (key !== '' && !nameByKey.has(key)) nameByKey.set(key, m.fullName);
        }

        const known = new Set(
            (await this.analytics.knownEmployeeKeys(emails, projectId)).map((k) => k.toLowerCase()),
        );
        const unlinked: UnlinkedEmployee[] = [];
        for (const m of members) {
            if (!m.isActive) continue;
            const key = normalizeEmail(m.email);
            if (key === '') unlinked.push({ id: m.userId, name: m.fullName, reason: 'no_email' });
            else if (!known.has(key)) {
                unlinked.push({ id: m.userId, name: m.fullName, reason: 'email_not_in_calls' });
            }
        }

        const scoreRows = (
            await this.scores.scoresForPeriod(projectId, mainMetricGroupId, emails, period, day)
        ).filter((r) => r.callsDay >= 1);
        const keys = scoreRows.map((r) => r.employeeKey);

        const baselines: Map<string, EmployeeBaselineSnapshot> =
            keys.length === 0
                ? new Map<string, EmployeeBaselineSnapshot>()
                : await this.reports.findBaselines(keys, period.reportMonth, period.reportDate);
        const mistakeRows =
            keys.length === 0
                ? []
                : await this.mistakes.mistakesForDay(
                      projectId,
                      mainMetricGroupId,
                      keys,
                      day,
                      this.settings.maxReasonsPerMistake,
                      this.settings.reasonMaxChars,
                  );

        const drafts: Draft[] = scoreRows.map((row) => {
            const own = mistakeRows.filter((m) => m.employeeKey === row.employeeKey);
            const selected = selectMistakes(
                own.map((m) =>
                    EmployeeMistake.create({
                        metricId: m.metricId,
                        title: m.title,
                        count: m.count,
                        text: null,
                    }),
                ),
                this.settings.maxMistakes,
            );
            return {
                key: row.employeeKey,
                fullName: nameByKey.get(row.employeeKey) ?? row.employeeKey,
                score: QualityScore.fromPercent(row.percent),
                callsPeriod: row.callsPeriod,
                callsDay: row.callsDay,
                mistakes: selected,
                reasons: new Map(own.map((m) => [m.metricId, m.reasons])),
            };
        });

        const debug: EmployeePhrasingDebug[] = [];
        const phrased = new Map<string, { source: PhrasingSource; texts: Map<string, string> }>();
        const withMistakes = drafts.filter((d) => d.mistakes.length > 0);
        const useLlm = input.llm && this.settings.llm.enabled;
        if (useLlm) {
            await runLimited(withMistakes, this.settings.llm.concurrency, async (draft) => {
                phrased.set(
                    draft.key,
                    await this.phrase(draft, debug, {
                        departmentId: input.departmentId,
                        date: period.reportDate,
                    }),
                );
            });
        }

        const employees = drafts.map((d) => {
            const result = phrased.get(d.key);
            const source: PhrasingSource =
                d.mistakes.length === 0 ? 'none' : (result?.source ?? 'fallback');
            const baseline = baselines.get(d.key) ?? null;
            return EmployeeDayResult.create({
                employeeKey: d.key,
                fullName: d.fullName,
                score: d.score,
                callsPeriod: d.callsPeriod,
                callsDay: d.callsDay,
                baseline,
                mistakes: d.mistakes.map((m) =>
                    EmployeeMistake.create({
                        metricId: m.metricId,
                        title: m.title,
                        count: m.count,
                        text: result?.texts.get(m.metricId) ?? null,
                    }),
                ),
                phrasing: source,
            });
        });

        const sorted = [...employees].sort(compareEmployees);
        const parts =
            sorted.length === 0
                ? []
                : formatPersonalReport(
                      { department, period, day, employees: sorted, unlinked },
                      {
                          targetPercent: this.settings.targetPercent,
                          stableDeltaPercent: this.settings.stableDeltaPercent,
                          messageMaxChars: this.settings.messageMaxChars,
                      },
                  );
        const report = PersonalQualityReport.create({
            reportDate: period.reportDate,
            department,
            headUserId: orgDepartment.headUserId ?? '',
            period,
            day,
            employees: sorted,
            unlinked,
            parts,
        });
        return { report, debug };
    }

    /** Формулировки для одного сотрудника; любой сбой LLM -> фолбэк (названия критериев). */
    private async phrase(
        draft: Draft,
        debug: EmployeePhrasingDebug[],
        logContext: { departmentId: string; date: string },
    ): Promise<{ source: PhrasingSource; texts: Map<string, string> }> {
        const items: PhrasingInputItem[] = draft.mistakes.map((m) => ({
            criterionId: m.metricId,
            title: m.title,
            count: m.count,
            totalCalls: draft.callsDay,
            reasons: draft.reasons.get(m.metricId) ?? [],
        }));
        const input: MistakePhrasingInput = { items };
        try {
            const output = await withTimeout(
                this.phrasing.phrase(input),
                this.settings.llm.timeoutMs,
            );
            const accepted = acceptPhrasing(input, output, this.settings.mistakeTextMaxChars);
            debug.push({ employee: draft.fullName, input, output, rejected: accepted.rejected });
            return { source: 'llm', texts: accepted.texts };
        } catch (error) {
            const message = error instanceof Error ? error.message : 'unknown error';
            debug.push({
                employee: draft.fullName,
                input,
                output: null,
                rejected: [],
                error: message,
            });
            if (!(error instanceof MistakePhrasingNotConfiguredError)) {
                this.logger.warn(
                    { ...logContext, err: error },
                    'Mistake phrasing failed: criterion titles are used',
                );
            }
            return { source: 'fallback', texts: new Map() };
        }
    }
}
