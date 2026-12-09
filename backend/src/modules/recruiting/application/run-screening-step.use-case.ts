import { Inject, Injectable } from '@nestjs/common';
import {
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    HhTemporaryError,
    RecruitingNotConfiguredError,
    SheetAccessDeniedError,
    SheetNotFoundError,
    TransientStepError,
} from '../domain/errors';
import { ClockPort } from '../domain/ports/clock.port';
import { HhResumeSearchPort } from '../domain/ports/hh-resume-search.port';
import { ResumeEvaluationRepositoryPort } from '../domain/ports/resume-evaluation-repository.port';
import { ResumeEvaluatorPort } from '../domain/ports/resume-evaluator.port';
import { ScreeningNotifierPort } from '../domain/ports/screening-notifier.port';
import { ScreeningQueuePort } from '../domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from '../domain/ports/screening-repository.port';
import { UnitOfWorkPort } from '../domain/ports/unit-of-work.port';
import { SpreadsheetPort } from '../domain/ports/spreadsheet.port';
import { ResumeEvaluation } from '../domain/resume-evaluation';
import { ResumeProjection } from '../domain/resume-projection';
import { type ResumeVerdict } from '../domain/resume-verdict';
import { type Screening } from '../domain/screening';
import { type FailedCode } from '../domain/screening-outcome';
import { SUMMARY_TOP_LIMIT } from '../domain/format-screening-summary';
import { type SearchResumeItem } from '../domain/search-resume-item';
import { SCREENING_BATCH_SIZE } from './screening-batch-size';

export type StepResult = 'continued' | 'finished' | 'skipped';

export interface RunScreeningStepInput {
    screeningId: string;
}

interface Evaluated {
    item: SearchResumeItem;
    verdict: ResumeVerdict;
}

const RESUME_ID_PATTERN = /\/resume\/([0-9a-z]+)/i;

/** Идентификатор резюме из ссылки hh; для чужих форматов - сама ссылка без пробелов. */
function linkKey(link: string): string {
    const trimmed = link.trim();
    return RESUME_ID_PATTERN.exec(trimmed)?.[1]?.toLowerCase() ?? trimmed;
}

/** Один шаг конвейера: страница выдачи, дедуп, оценка пачками, запись в лист, счётчики. */
@Injectable()
export class RunScreeningStepUseCase {
    constructor(
        private readonly screenings: ScreeningRepositoryPort,
        private readonly evaluations: ResumeEvaluationRepositoryPort,
        private readonly search: HhResumeSearchPort,
        private readonly sheet: SpreadsheetPort,
        private readonly evaluator: ResumeEvaluatorPort,
        private readonly queue: ScreeningQueuePort,
        private readonly notifier: ScreeningNotifierPort,
        private readonly clock: ClockPort,
        private readonly unitOfWork: UnitOfWorkPort,
        @Inject(SCREENING_BATCH_SIZE) private readonly batchSize: number,
    ) {}

    /**
     * @throws TransientStepError временный сбой: процессор повторяет шаг.
     */
    async execute(input: RunScreeningStepInput): Promise<StepResult> {
        const screening = await this.screenings.findById(input.screeningId);
        if (!screening) return 'skipped';
        if (screening.isFinished) {
            // Повтор job'а после сбоя отправки итога: сообщение идемпотентно по dedupKey.
            await this.notifyFinished(screening);
            return 'skipped';
        }

        screening.start(this.clock.now());
        if (!(await this.screenings.save(screening))) return 'skipped';

        try {
            return await this.processPage(screening);
        } catch (error) {
            const code = failedCodeOf(error);
            if (code === null) throw toTransient(error);
            return this.fail(screening, code);
        }
    }

    private async processPage(screening: Screening): Promise<StepResult> {
        const { plan } = screening;
        const target = plan.sheet;

        if (target.createHeaders && screening.cursor.nextPage === 0) {
            await this.sheet.writeHeaders(target);
        }
        const onSheet = await this.readSheetKeys(screening);

        const page = await this.search.searchPage(
            plan.search,
            screening.cursor.nextPage,
            screening.cursor.perPage,
        );
        const candidates = await this.pickCandidates(screening, page.items, onSheet);
        const evaluated = await this.evaluateAll(screening, candidates);

        const matches = evaluated.filter((entry) => entry.verdict.decision === 'match');
        // Сначала лист: если запись упала, вердикты не сохранены и повтор оценит страницу заново.
        const written = await this.writeMatches(screening, matches);

        const now = this.clock.now();
        const records = evaluated.map((entry) => {
            const record = ResumeEvaluation.create({
                screeningId: screening.id,
                resumeId: entry.item.id,
                resumeUrl: entry.item.alternateUrl,
                verdict: entry.verdict,
                evaluatedAt: now,
            });
            if (written.includes(entry.item.id)) record.markWritten(now);
            return record;
        });

        screening.recordPage({
            viewed: candidates.length,
            evaluated: evaluated.length,
            matched: matches.length,
            written: written.length,
            pageWasEmpty: page.items.length === 0,
        });
        await this.syncCancelFlag(screening);

        const next = screening.nextAfterPage();
        if (next === 'continue') {
            // Вердикты и прогресс страницы фиксируются вместе: повтор не потеряет и не задвоит их.
            await this.unitOfWork.run(async () => {
                await this.evaluations.insertMany(records);
                await this.screenings.save(screening);
            });
            await this.queue.enqueueStep(screening.id, undefined, { continuation: true });
            return 'continued';
        }
        screening.finish(next, this.clock.now());
        return this.publishFinal(screening, records);
    }

    private async readSheetKeys(screening: Screening): Promise<Set<string>> {
        const { sheet } = screening.plan;
        const column = await this.sheet.readColumn(sheet, sheet.linkColumn);
        return new Set(column.map(linkKey));
    }

    private async pickCandidates(
        screening: Screening,
        items: SearchResumeItem[],
        onSheet: Set<string>,
    ): Promise<SearchResumeItem[]> {
        const seen = new Set<string>();
        const fresh = items.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return !onSheet.has(item.id.toLowerCase()) && !onSheet.has(linkKey(item.alternateUrl));
        });
        const known = await this.evaluations.evaluatedIds(
            screening.id,
            fresh.map((item) => item.id),
        );
        const unknown = fresh.filter((item) => !known.has(item.id));
        return unknown.slice(0, Math.max(0, screening.remainingToView));
    }

    private async evaluateAll(
        screening: Screening,
        candidates: SearchResumeItem[],
    ): Promise<Evaluated[]> {
        const result: Evaluated[] = [];
        const size = Math.max(1, this.batchSize);
        for (let from = 0; from < candidates.length; from += size) {
            const batch = candidates.slice(from, from + size);
            const keyed = batch.map((item, index) => ({ item, key: `r${String(from + index)}` }));
            const verdicts = await this.evaluator.evaluate(
                screening.plan.criteria,
                keyed.map(({ item, key }) => ResumeProjection.fromSearchItem(item, key)),
            );
            for (const { item, key } of keyed) {
                const verdict = verdicts.get(key);
                if (!verdict) {
                    throw new TransientStepError(`Оценщик не вернул вердикт для ${key}`);
                }
                result.push({ item, verdict });
            }
        }
        return result;
    }

    /** Перечитывает колонку ссылок и дописывает не больше remainingToWrite новых строк. */
    private async writeMatches(screening: Screening, matches: Evaluated[]): Promise<string[]> {
        if (matches.length === 0 || screening.remainingToWrite <= 0) return [];
        const onSheet = await this.readSheetKeys(screening);
        const toWrite = matches
            .filter(
                (entry) =>
                    !onSheet.has(entry.item.id.toLowerCase()) &&
                    !onSheet.has(linkKey(entry.item.alternateUrl)),
            )
            .slice(0, screening.remainingToWrite);
        if (toWrite.length === 0) return [];

        await this.sheet.appendRows(
            screening.plan.sheet,
            toWrite.map((entry) => ({
                link: entry.item.alternateUrl,
                summary: entry.verdict.toSheetSummary(),
            })),
        );
        return toWrite.map((entry) => entry.item.id);
    }

    /** Отмена могла прийти во время шага: подхватываем флаг из хранилища. */
    private async syncCancelFlag(screening: Screening): Promise<void> {
        if (screening.cancelRequested) return;
        const fresh = await this.screenings.findById(screening.id);
        if (fresh?.cancelRequested === true) screening.requestCancel(this.clock.now());
    }

    private async fail(screening: Screening, code: FailedCode): Promise<StepResult> {
        screening.fail(code, this.clock.now());
        return this.publishFinal(screening);
    }

    private async publishFinal(
        screening: Screening,
        records: ResumeEvaluation[] = [],
    ): Promise<StepResult> {
        const saved = await this.unitOfWork.run(async () => {
            await this.evaluations.insertMany(records);
            return this.screenings.save(screening);
        });
        if (!saved) return 'skipped';
        await this.notifyFinished(screening);
        return 'finished';
    }

    private async notifyFinished(screening: Screening): Promise<void> {
        const top = await this.evaluations.topWritten(screening.id, SUMMARY_TOP_LIMIT);
        await this.notifier.finished(screening, top);
    }
}

function failedCodeOf(error: unknown): FailedCode | null {
    if (error instanceof HhAuthorizationLostError) return 'hh_auth_lost';
    if (error instanceof HhDailyLimitError) return 'hh_daily_limit';
    if (error instanceof SheetAccessDeniedError || error instanceof SheetNotFoundError) {
        return 'sheet_access_lost';
    }
    // Повтор не поможет: параметры поиска отклонены или модуль не настроен.
    if (error instanceof HhInvalidParamsError || error instanceof RecruitingNotConfiguredError) {
        return 'internal';
    }
    return null;
}

function toTransient(error: unknown): unknown {
    if (error instanceof HhTemporaryError) {
        return new TransientStepError(error.message);
    }
    return error;
}
