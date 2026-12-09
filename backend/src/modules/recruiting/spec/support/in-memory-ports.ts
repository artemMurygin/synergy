import { type ResumeEvaluation } from '../../domain/resume-evaluation';
import { type Screening } from '../../domain/screening';
import { type ScreeningCriteria } from '../../domain/screening-criteria';
import { type ResumeProjection } from '../../domain/resume-projection';
import { type ResumeVerdict } from '../../domain/resume-verdict';
import { type SearchParams } from '../../domain/search-params';
import { type SheetLink } from '../../domain/sheet-link';
import { type SheetTarget } from '../../domain/sheet-target';
import { ClockPort } from '../../domain/ports/clock.port';
import { HhAccessTokenPort } from '../../domain/ports/hh-access-token.port';
import { HhResumeSearchPort, type SearchPage } from '../../domain/ports/hh-resume-search.port';
import { ImageReaderPort } from '../../domain/ports/image-reader.port';
import { RecruitingAccessPort } from '../../domain/ports/recruiting-access.port';
import { ResumeEvaluationRepositoryPort } from '../../domain/ports/resume-evaluation-repository.port';
import { ResumeEvaluatorPort } from '../../domain/ports/resume-evaluator.port';
import { ScreeningNotifierPort } from '../../domain/ports/screening-notifier.port';
import {
    type EnqueueStepOptions,
    ScreeningQueuePort,
} from '../../domain/ports/screening-queue.port';
import { UnitOfWorkPort } from '../../domain/ports/unit-of-work.port';
import { ScreeningRepositoryPort } from '../../domain/ports/screening-repository.port';
import {
    type SheetDescription,
    type SheetRow,
    SpreadsheetPort,
} from '../../domain/ports/spreadsheet.port';
import type { AgentRunContext } from '../../../../shared/agent-capability/agent-run-context';
import { isFinalStatus } from '../../domain/screening-status';

export class InMemoryClock extends ClockPort {
    constructor(public current: Date = new Date('2026-12-09T10:00:00Z')) {
        super();
    }
    now(): Date {
        return this.current;
    }
    advance(ms: number): void {
        this.current = new Date(this.current.getTime() + ms);
    }
}

export class InMemoryHhAccessToken extends HhAccessTokenPort {
    constructor(public token: string | null = 'test-token') {
        super();
    }
    getAccessToken(): string | null {
        return this.token;
    }
}

/** Выдача из заранее заданных страниц; `error` бросается при первом обращении. */
export class InMemoryHhResumeSearch extends HhResumeSearchPort {
    readonly calls: { params: SearchParams; page: number; perPage: number }[] = [];
    error: Error | null = null;
    constructor(public pages: SearchPage[] = []) {
        super();
    }
    searchPage(params: SearchParams, page: number, perPage: number): Promise<SearchPage> {
        this.calls.push({ params, page, perPage });
        if (this.error) return Promise.reject(this.error);
        const found = this.pages[0]?.found ?? 0;
        return Promise.resolve(this.pages[page] ?? { found, pages: this.pages.length, items: [] });
    }
}

export class InMemorySpreadsheet extends SpreadsheetPort {
    column: string[] = [];
    readonly written: SheetRow[] = [];
    headersWritten = 0;
    description: SheetDescription | null = null;
    error: Error | null = null;
    email: string | null = 'bot@project.iam.gserviceaccount.com';

    describeSheet(_link: SheetLink): Promise<SheetDescription> {
        if (this.error) return Promise.reject(this.error);
        if (!this.description) return Promise.reject(new Error('description not set'));
        return Promise.resolve(this.description);
    }
    readColumn(_target: SheetTarget, _column: string): Promise<string[]> {
        if (this.error) return Promise.reject(this.error);
        return Promise.resolve([...this.column, ...this.written.map((row) => row.link)]);
    }
    writeHeaders(_target: SheetTarget): Promise<void> {
        if (this.error) return Promise.reject(this.error);
        this.headersWritten += 1;
        return Promise.resolve();
    }
    appendRows(_target: SheetTarget, rows: SheetRow[]): Promise<void> {
        if (this.error) return Promise.reject(this.error);
        this.written.push(...rows);
        return Promise.resolve();
    }
    serviceAccountEmail(): string | null {
        return this.email;
    }
}

/** Вердикт по key; по умолчанию все `match` с баллом 7. Пропущенный key можно имитировать через `omit`. */
export class InMemoryResumeEvaluator extends ResumeEvaluatorPort {
    readonly batches: ResumeProjection[][] = [];
    readonly verdicts = new Map<string, ResumeVerdict>();
    omit = new Set<string>();
    error: Error | null = null;
    constructor(private readonly fallback: (key: string) => ResumeVerdict) {
        super();
    }
    evaluate(
        _criteria: ScreeningCriteria,
        projections: ResumeProjection[],
    ): Promise<Map<string, ResumeVerdict>> {
        this.batches.push(projections);
        if (this.error) return Promise.reject(this.error);
        const result = new Map<string, ResumeVerdict>();
        for (const projection of projections) {
            if (this.omit.has(projection.key)) continue;
            result.set(
                projection.key,
                this.verdicts.get(projection.key) ?? this.fallback(projection.key),
            );
        }
        return Promise.resolve(result);
    }
}

export class InMemoryScreeningRepository extends ScreeningRepositoryPort {
    readonly items = new Map<string, Screening>();
    private counter = 0;
    nextNumber(): Promise<number> {
        this.counter += 1;
        return Promise.resolve(this.counter);
    }
    insert(screening: Screening): Promise<void> {
        this.items.set(screening.id, screening);
        return Promise.resolve();
    }
    save(screening: Screening): Promise<boolean> {
        const stored = this.items.get(screening.id);
        if (stored && stored !== screening && stored.isFinished) return Promise.resolve(false);
        this.items.set(screening.id, screening);
        return Promise.resolve(true);
    }
    saveCancelledFromQueued(screening: Screening): Promise<boolean> {
        const stored = this.items.get(screening.id);
        if (stored && stored !== screening && stored.status !== 'queued') {
            return Promise.resolve(false);
        }
        this.items.set(screening.id, screening);
        return Promise.resolve(true);
    }
    markCancelRequested(id: string): Promise<boolean> {
        const stored = this.items.get(id);
        if (stored?.status !== 'running') return Promise.resolve(false);
        stored.requestCancel(new Date());
        return Promise.resolve(true);
    }
    findOwned(id: string, ownerId: string): Promise<Screening | null> {
        const item = this.items.get(id);
        return Promise.resolve(item?.ownerId === ownerId ? item : null);
    }
    findOwnedByNumber(number: number, ownerId: string): Promise<Screening | null> {
        const item = [...this.items.values()].find(
            (entry) => entry.number === number && entry.ownerId === ownerId,
        );
        return Promise.resolve(item ?? null);
    }
    findLatestOwned(ownerId: string): Promise<Screening | null> {
        const own = [...this.items.values()].filter((item) => item.ownerId === ownerId);
        own.sort((a, b) => b.number - a.number);
        return Promise.resolve(own[0] ?? null);
    }
    findActiveOwned(ownerId: string): Promise<Screening | null> {
        const active = [...this.items.values()].find(
            (item) => item.ownerId === ownerId && !isFinalStatus(item.status),
        );
        return Promise.resolve(active ?? null);
    }
    findAllActive(): Promise<Screening[]> {
        return Promise.resolve(
            [...this.items.values()].filter((item) => !isFinalStatus(item.status)),
        );
    }
    findById(id: string): Promise<Screening | null> {
        return Promise.resolve(this.items.get(id) ?? null);
    }
}

export class InMemoryResumeEvaluationRepository extends ResumeEvaluationRepositoryPort {
    readonly items: ResumeEvaluation[] = [];
    evaluatedIds(screeningId: string, ids: string[]): Promise<Set<string>> {
        const known = new Set(
            this.items.filter((item) => item.screeningId === screeningId).map((i) => i.resumeId),
        );
        return Promise.resolve(new Set(ids.filter((id) => known.has(id))));
    }
    insertMany(evaluations: ResumeEvaluation[]): Promise<void> {
        for (const evaluation of evaluations) {
            const exists = this.items.some(
                (item) =>
                    item.screeningId === evaluation.screeningId &&
                    item.resumeId === evaluation.resumeId,
            );
            if (!exists) this.items.push(evaluation);
        }
        return Promise.resolve();
    }
    findUnwrittenMatches(screeningId: string): Promise<ResumeEvaluation[]> {
        return Promise.resolve(
            this.items.filter(
                (item) =>
                    item.screeningId === screeningId &&
                    item.verdict.decision === 'match' &&
                    !item.isWritten,
            ),
        );
    }
    markWritten(screeningId: string, ids: string[], at: Date): Promise<void> {
        for (const item of this.items) {
            if (item.screeningId === screeningId && ids.includes(item.resumeId)) {
                item.markWritten(at);
            }
        }
        return Promise.resolve();
    }
    findByResume(screeningId: string, resumeId: string): Promise<ResumeEvaluation | null> {
        const item = this.items.find(
            (entry) => entry.screeningId === screeningId && entry.resumeId === resumeId,
        );
        return Promise.resolve(item ?? null);
    }
    topWritten(screeningId: string, limit: number): Promise<ResumeEvaluation[]> {
        return Promise.resolve(
            this.items
                .filter((item) => item.screeningId === screeningId && item.isWritten)
                .sort((a, b) => b.verdict.score - a.verdict.score)
                .slice(0, limit),
        );
    }
}

export class InMemoryUnitOfWork extends UnitOfWorkPort {
    run<T>(work: () => Promise<T>): Promise<T> {
        return work();
    }
}

export class InMemoryScreeningQueue extends ScreeningQueuePort {
    readonly steps: {
        screeningId: string;
        delayMs: number | undefined;
        continuation: boolean;
    }[] = [];
    enqueueStep(
        screeningId: string,
        delayMs?: number,
        options?: EnqueueStepOptions,
    ): Promise<void> {
        this.steps.push({ screeningId, delayMs, continuation: options?.continuation === true });
        return Promise.resolve();
    }
}

export class InMemoryRecruitingAccess extends RecruitingAccessPort {
    readonly allowed = new Set<string>();
    readonly calls: string[] = [];
    canScreen(userId: string): Promise<boolean> {
        this.calls.push(userId);
        return Promise.resolve(this.allowed.has(userId));
    }
}

export class InMemoryImageReader extends ImageReaderPort {
    readonly calls: { fileId: string; question: string }[] = [];
    text = '';
    error: Error | null = null;
    read(_ctx: AgentRunContext, fileId: string, question: string): Promise<string> {
        this.calls.push({ fileId, question });
        if (this.error) return Promise.reject(this.error);
        return Promise.resolve(this.text);
    }
}

export class InMemoryScreeningNotifier extends ScreeningNotifierPort {
    readonly finishedCalls: { screening: Screening; top: ResumeEvaluation[] }[] = [];
    finished(screening: Screening, top: ResumeEvaluation[]): Promise<void> {
        this.finishedCalls.push({ screening, top });
        return Promise.resolve();
    }
}
