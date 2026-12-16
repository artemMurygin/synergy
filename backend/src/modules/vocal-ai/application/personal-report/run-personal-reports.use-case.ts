import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { PermanentDeliveryError } from '../../../../shared/outbox/domain/delivery-errors';
import type { OrgDepartment } from '../../domain/analytics/org-snapshot';
import { ClockPort } from '../../domain/ports/clock.port';
import { ORG_STRUCTURE_PORT, type OrgStructurePort } from '../../domain/ports/org-structure.port';
import { PersonalReportRepositoryPort } from '../../domain/ports/personal-report-repository.port';
import type { QualityReportStatus } from '../../domain/quality-report/daily-quality-report';
import { ReportPeriod } from '../../domain/quality-report/report-period';
import { BuildPersonalReportUseCase } from './build-personal-report.use-case';
import { DeliverPersonalReportUseCase } from './deliver-personal-report.use-case';
import { PersonalReportSettingsPort } from './personal-report-settings.port';

export interface RunPersonalReportsInput {
    /** Момент формирования (дата отчёта и «вчера» считаются от него). */
    readonly formedAt: Date;
    /** false — только сохранить (`skipped`, `manual_no_send`), true — как ежедневный запуск. */
    readonly send: boolean;
    /** Ограничить обход отделами белого списка; вне списка — ошибка запроса. */
    readonly departmentIds?: readonly string[];
    /** Пропустить отделы (повтор задания после постоянного сбоя доставки, чтобы не переотправить часть). */
    readonly excludeDepartmentIds?: readonly string[];
}

export type PersonalRunOutcome =
    | 'sent'
    | 'already_handled'
    | 'skipped'
    | 'failed'
    | 'retry_later'
    | 'saved'
    | 'already_exists'
    | 'no_calls';

export interface PersonalRunResult {
    readonly departmentId: string;
    readonly outcome: PersonalRunOutcome;
    /** Статус записи после запуска; null — записи нет. */
    readonly status: QualityReportStatus | null;
    readonly retryAfterMs?: number;
    /** Часть могла уйти в Telegram, но прогресс не сохранён: отдел не повторять в этом задании. */
    readonly permanentFailure?: true;
}

/** Причина `skipped` у отчёта, сохранённого вручную без отправки. */
const MANUAL_NO_SEND = 'manual_no_send';

/** Обход отделов белого списка: создать отчёт, если его нет, затем доставить (или только сохранить). */
@Injectable()
export class RunPersonalReportsUseCase {
    constructor(
        @Inject(ORG_STRUCTURE_PORT) private readonly org: OrgStructurePort,
        private readonly build: BuildPersonalReportUseCase,
        private readonly deliver: DeliverPersonalReportUseCase,
        private readonly reports: PersonalReportRepositoryPort,
        private readonly settings: PersonalReportSettingsPort,
        private readonly clock: ClockPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(RunPersonalReportsUseCase.name);
    }

    async execute(input: RunPersonalReportsInput): Promise<PersonalRunResult[]> {
        const snapshot = await this.org.snapshot();
        const whitelisted = snapshot.departments.filter(
            (d) => d.headUserId !== null && this.settings.recipientUserIds.has(d.headUserId),
        );
        const excluded = new Set(input.excludeDepartmentIds);
        const departments = this.select(whitelisted, input.departmentIds).filter(
            (d) => !excluded.has(d.id),
        );
        const reportDate = ReportPeriod.forFormation(input.formedAt).reportDate;

        const results: PersonalRunResult[] = [];
        for (const department of departments) {
            results.push(await this.runDepartment(department.id, reportDate, input));
        }
        this.logger.info(
            { date: reportDate, isSend: input.send, count: results.length },
            'Personal reports run',
        );
        return results;
    }

    private select(
        whitelisted: readonly OrgDepartment[],
        requested: readonly string[] | undefined,
    ): OrgDepartment[] {
        if (requested === undefined) return [...whitelisted];
        const allowed = new Set(whitelisted.map((d) => d.id));
        const outside = requested.filter((id) => !allowed.has(id));
        if (outside.length > 0) {
            throw new ArgumentInvalidError(
                `Отделы вне белого списка получателей: ${outside.join(', ')}`,
            );
        }
        const wanted = new Set(requested);
        return whitelisted.filter((d) => wanted.has(d.id));
    }

    private async runDepartment(
        departmentId: string,
        reportDate: string,
        input: RunPersonalReportsInput,
    ): Promise<PersonalRunResult> {
        const existing = await this.reports.find(reportDate, departmentId);
        let isNew = false;
        if (existing === null) {
            const { report } = await this.build.execute({
                departmentId,
                formedAt: input.formedAt,
                llm: true,
            });
            const stored = await this.reports.createIfAbsent(report);
            isNew = stored.status === report.status;
            if (isNew && report.employees.length === 0) {
                return { departmentId, outcome: 'no_calls', status: stored.status };
            }
        }

        if (!input.send) {
            if (!isNew) {
                const status =
                    (existing ?? (await this.reports.find(reportDate, departmentId)))?.status ??
                    null;
                return { departmentId, outcome: 'already_exists', status };
            }
            const stored = await this.reports.find(reportDate, departmentId);
            if (stored?.status !== 'pending') {
                return { departmentId, outcome: 'already_exists', status: stored?.status ?? null };
            }
            stored.skip(MANUAL_NO_SEND);
            await this.reports.save(stored);
            return { departmentId, outcome: 'saved', status: stored.status };
        }
        return this.send(departmentId, reportDate);
    }

    private async send(departmentId: string, reportDate: string): Promise<PersonalRunResult> {
        let result: Awaited<ReturnType<DeliverPersonalReportUseCase['execute']>>;
        try {
            result = await this.deliver.execute({
                reportDate,
                departmentId,
                now: this.clock.now(),
            });
        } catch (error) {
            if (!(error instanceof PermanentDeliveryError)) throw error;
            // Сбой одного отдела не должен останавливать обход остальных (спека «Однократная доставка»).
            this.logger.error(
                { departmentId, date: reportDate, err: error },
                'Personal report delivery failed permanently',
            );
            const status = (await this.reports.find(reportDate, departmentId))?.status ?? null;
            return { departmentId, outcome: 'failed', status, permanentFailure: true };
        }
        const status = (await this.reports.find(reportDate, departmentId))?.status ?? null;
        if (typeof result === 'string') return { departmentId, outcome: result, status };
        return {
            departmentId,
            outcome: 'retry_later',
            status,
            retryAfterMs: result.retryAfterMs,
        };
    }
}
