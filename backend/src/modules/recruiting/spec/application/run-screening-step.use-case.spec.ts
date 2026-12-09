import { beforeEach, describe, expect, it } from 'vitest';
import { RunScreeningStepUseCase } from '../../application/run-screening-step.use-case';
import {
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    HhTemporaryError,
    SheetAccessDeniedError,
    TransientStepError,
} from '../../domain/errors';
import { type SearchPage } from '../../domain/ports/hh-resume-search.port';
import { ResumeEvaluation } from '../../domain/resume-evaluation';
import { ResumeVerdict } from '../../domain/resume-verdict';
import { Screening } from '../../domain/screening';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { ScreeningPlan } from '../../domain/screening-plan';
import { SearchParams } from '../../domain/search-params';
import { type SearchResumeItem } from '../../domain/search-resume-item';
import { parseSearchResumeItem } from '../../infrastructure/hh/search-resume-item.schema';
import { SheetTarget } from '../../domain/sheet-target';
import {
    InMemoryClock,
    InMemoryHhResumeSearch,
    InMemoryResumeEvaluationRepository,
    InMemoryResumeEvaluator,
    InMemoryScreeningNotifier,
    InMemoryScreeningQueue,
    InMemoryScreeningRepository,
    InMemorySpreadsheet,
    InMemoryUnitOfWork,
} from '../support/in-memory-ports';

const verdict = (
    decision: 'match' | 'reject',
    score = 7,
    unverifiable: string[] = [],
): ResumeVerdict =>
    ResumeVerdict.create({ decision, score, summary: `Саммари ${decision}.`, unverifiable });

const item = (id: string): SearchResumeItem =>
    parseSearchResumeItem({
        id,
        alternate_url: `https://hh.ru/resume/${id}`,
        title: `Менеджер ${id}`,
    });

const page = (ids: string[], found = 500): SearchPage => ({
    found,
    pages: 5,
    items: ids.map(item),
});

interface Setup {
    target?: number;
    maxViewed?: number;
    createHeaders?: boolean;
    batchSize?: number;
}

interface Ctx {
    useCase: RunScreeningStepUseCase;
    screenings: InMemoryScreeningRepository;
    evaluations: InMemoryResumeEvaluationRepository;
    search: InMemoryHhResumeSearch;
    sheet: InMemorySpreadsheet;
    evaluator: InMemoryResumeEvaluator;
    queue: InMemoryScreeningQueue;
    notifier: InMemoryScreeningNotifier;
    screening: Screening;
}

function build(setup: Setup = {}): Ctx {
    const screenings = new InMemoryScreeningRepository();
    const evaluations = new InMemoryResumeEvaluationRepository();
    const search = new InMemoryHhResumeSearch();
    const sheet = new InMemorySpreadsheet();
    const evaluator = new InMemoryResumeEvaluator(() => verdict('match'));
    const queue = new InMemoryScreeningQueue();
    const notifier = new InMemoryScreeningNotifier();
    const clock = new InMemoryClock();
    const useCase = new RunScreeningStepUseCase(
        screenings,
        evaluations,
        search,
        sheet,
        evaluator,
        queue,
        notifier,
        clock,
        new InMemoryUnitOfWork(),
        setup.batchSize ?? 10,
    );
    const screening = Screening.create({
        id: 's1',
        number: 42,
        ownerId: 'u1',
        sessionId: 'c1',
        plan: ScreeningPlan.create({
            title: 'Менеджеры ВЭД',
            search: SearchParams.create({ text: 'ВЭД' }),
            criteria: ScreeningCriteria.create({ mustHave: ['ВЭД'] }),
            target: setup.target ?? 30,
            maxViewed: setup.maxViewed,
            sheet: SheetTarget.create({
                spreadsheetId: 'abc',
                sheetId: 0,
                sheetTitle: 'Лист1',
                linkColumn: 'A',
                summaryColumn: 'B',
                createHeaders: setup.createHeaders ?? false,
            }),
        }),
        now: clock.now(),
    });
    void screenings.insert(screening);
    return {
        useCase,
        screenings,
        evaluations,
        search,
        sheet,
        evaluator,
        queue,
        notifier,
        screening,
    };
}

describe('RunScreeningStepUseCase: первый шаг и страница', () => {
    let ctx: Ctx;

    beforeEach(() => {
        ctx = build();
    });

    it('переводит задачу в running, пишет совпавшие и ставит следующий шаг', async () => {
        ctx.search.pages = [page(['a', 'b', 'c'])];
        ctx.evaluator.verdicts.set('r1', verdict('reject', 2));

        const result = await ctx.useCase.execute({ screeningId: 's1' });

        expect(result).toBe('continued');
        expect(ctx.screening.status).toBe('running');
        expect(ctx.screening.startedAt).not.toBeNull();
        expect(ctx.screening.counters).toMatchObject({
            viewed: 3,
            evaluated: 3,
            matched: 2,
            written: 2,
        });
        expect(ctx.screening.cursor.nextPage).toBe(1);
        expect(ctx.sheet.written.map((row) => row.link)).toEqual([
            'https://hh.ru/resume/a',
            'https://hh.ru/resume/c',
        ]);
        expect(ctx.queue.steps).toEqual([
            { screeningId: 's1', delayMs: undefined, continuation: true },
        ]);
        expect(ctx.notifier.finishedCalls).toHaveLength(0);
        expect(ctx.evaluations.items).toHaveLength(3);
        expect(ctx.evaluations.items.filter((e) => e.isWritten)).toHaveLength(2);
    });

    it('читает страницу по курсору задачи и передаёт пачку без идентификатора резюме', async () => {
        ctx.search.pages = [page(['a'])];
        await ctx.useCase.execute({ screeningId: 's1' });

        expect(ctx.search.calls).toHaveLength(1);
        expect(ctx.search.calls[0]).toMatchObject({ page: 0, perPage: 100 });
        const projection = ctx.evaluator.batches[0]?.[0];
        expect(projection.key).not.toBe('a');
        expect(JSON.stringify(projection)).not.toContain('hh.ru/resume');
    });

    it('при createHeaders пишет заголовки на первой странице', async () => {
        ctx = build({ createHeaders: true });
        ctx.search.pages = [page(['a'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.sheet.headersWritten).toBe(1);
    });

    it('без createHeaders заголовки не пишет', async () => {
        ctx.search.pages = [page(['a'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.sheet.headersWritten).toBe(0);
    });

    it('отбрасывает резюме, уже бывшие на листе, и уже оценённые в задаче', async () => {
        ctx.sheet.column = ['Ссылка', 'https://hh.ru/resume/a'];
        await ctx.evaluations.insertMany([
            ResumeEvaluation.create({
                screeningId: 's1',
                resumeId: 'b',
                resumeUrl: 'https://hh.ru/resume/b',
                verdict: verdict('reject', 1),
                evaluatedAt: new Date(),
            }),
        ]);
        ctx.search.pages = [page(['a', 'b', 'c', 'c'])];

        await ctx.useCase.execute({ screeningId: 's1' });

        expect(ctx.evaluator.batches.flat()).toHaveLength(1);
        expect(ctx.sheet.written.map((row) => row.link)).toEqual(['https://hh.ru/resume/c']);
        expect(ctx.screening.counters.viewed).toBe(1);
    });

    it('оценивает пачками по batchSize', async () => {
        ctx = build({ batchSize: 2 });
        ctx.search.pages = [page(['a', 'b', 'c', 'd', 'e'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.evaluator.batches.map((batch) => batch.length)).toEqual([2, 2, 1]);
    });

    it('не оценивает больше remainingToView', async () => {
        ctx = build({ maxViewed: 3, target: 30 });
        ctx.search.pages = [page(['a', 'b', 'c', 'd', 'e'])];
        const result = await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.evaluator.batches.flat()).toHaveLength(3);
        expect(ctx.screening.counters.viewed).toBe(3);
        expect(result).toBe('finished');
        expect(ctx.screening.outcome).toEqual({ kind: 'completed', reason: 'limit_reached' });
    });

    it('дописывает не больше remainingToWrite, остальные match остаются незаписанными', async () => {
        ctx = build({ target: 2 });
        ctx.search.pages = [page(['a', 'b', 'c', 'd'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.sheet.written).toHaveLength(2);
        expect(ctx.screening.counters).toMatchObject({ matched: 4, written: 2 });
        expect(ctx.evaluations.items.filter((e) => e.isWritten).map((e) => e.resumeId)).toEqual([
            'a',
            'b',
        ]);
    });

    it('добавляет в саммари строку о непроверяемых критериях', async () => {
        ctx.evaluator.verdicts.set('r0', verdict('match', 8, ['английский C1']));
        ctx.search.pages = [page(['a'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.sheet.written[0]?.summary).toContain('Не видно в выдаче: английский C1');
    });

    it('сохраняет вердикты и прогресс на странице без совпадений', async () => {
        ctx.evaluator.verdicts.set('r0', verdict('reject', 1));
        ctx.search.pages = [page(['a'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.sheet.written).toHaveLength(0);
        expect(ctx.evaluations.items).toHaveLength(1);
        expect(ctx.screening.counters).toMatchObject({
            viewed: 1,
            evaluated: 1,
            matched: 0,
            written: 0,
        });
    });
});

describe('RunScreeningStepUseCase: финал и ошибки', () => {
    it('target_reached: завершает задачу и шлёт итог с топ-5', async () => {
        const ctx = build({ target: 3 });
        ctx.search.pages = [page(['a', 'b', 'c'])];

        const result = await ctx.useCase.execute({ screeningId: 's1' });

        expect(result).toBe('finished');
        expect(ctx.screening.status).toBe('completed');
        expect(ctx.screening.outcome).toEqual({ kind: 'completed', reason: 'target_reached' });
        expect(ctx.queue.steps).toHaveLength(0);
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
        expect(ctx.notifier.finishedCalls[0]?.top).toHaveLength(3);
    });

    it('топ ограничен пятью резюме', async () => {
        const ctx = build({ target: 7 });
        ctx.search.pages = [page(['a', 'b', 'c', 'd', 'e', 'f', 'g'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.notifier.finishedCalls[0]?.top).toHaveLength(5);
    });

    it('exhausted: пустая страница завершает задачу', async () => {
        const ctx = build();
        ctx.search.pages = [page([])];
        const result = await ctx.useCase.execute({ screeningId: 's1' });
        expect(result).toBe('finished');
        expect(ctx.screening.outcome).toEqual({ kind: 'completed', reason: 'exhausted' });
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
    });

    it('отмена во время шага: после страницы cancelled и итог', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a'])];
        ctx.screening.start(new Date());
        ctx.screening.requestCancel(new Date());

        const result = await ctx.useCase.execute({ screeningId: 's1' });

        expect(result).toBe('finished');
        expect(ctx.screening.status).toBe('cancelled');
        expect(ctx.sheet.written).toHaveLength(1);
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
        expect(ctx.queue.steps).toHaveLength(0);
    });

    it.each([
        ['HhAuthorizationLostError', new HhAuthorizationLostError(), 'hh_auth_lost'],
        ['HhDailyLimitError', new HhDailyLimitError(), 'hh_daily_limit'],
    ])('%s -> failed/%s с итоговым сообщением', async (_name, error, code) => {
        const ctx = build();
        ctx.search.error = error;
        const result = await ctx.useCase.execute({ screeningId: 's1' });
        expect(result).toBe('finished');
        expect(ctx.screening.status).toBe('failed');
        expect(ctx.screening.outcome).toEqual({ kind: 'failed', code });
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
        expect(ctx.queue.steps).toHaveLength(0);
    });

    it('SheetAccessDeniedError -> failed/sheet_access_lost с итоговым сообщением', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a'])];
        ctx.sheet.error = new SheetAccessDeniedError('bot@x.iam');
        const result = await ctx.useCase.execute({ screeningId: 's1' });
        expect(result).toBe('finished');
        expect(ctx.screening.outcome).toEqual({ kind: 'failed', code: 'sheet_access_lost' });
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
    });

    it('сбой после успешных страниц сохраняет ранее записанное и отдаёт его в топ', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a', 'b'])];
        await ctx.useCase.execute({ screeningId: 's1' });
        ctx.search.error = new HhDailyLimitError();
        await ctx.useCase.execute({ screeningId: 's1' });
        expect(ctx.screening.counters.written).toBe(2);
        expect(ctx.notifier.finishedCalls[0]?.top).toHaveLength(2);
    });

    it('временный сбой оценщика -> TransientStepError, прогресс не меняется', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a'])];
        ctx.evaluator.omit.add('r0');
        await expect(ctx.useCase.execute({ screeningId: 's1' })).rejects.toBeInstanceOf(
            TransientStepError,
        );
        expect(ctx.screening.counters.viewed).toBe(0);
        expect(ctx.screening.cursor.nextPage).toBe(0);
        expect(ctx.sheet.written).toHaveLength(0);
        expect(ctx.notifier.finishedCalls).toHaveLength(0);
    });

    it('временный сбой hh -> TransientStepError', async () => {
        const ctx = build();
        ctx.search.error = new HhTemporaryError('hh 503');
        await expect(ctx.useCase.execute({ screeningId: 's1' })).rejects.toBeInstanceOf(
            TransientStepError,
        );
        expect(ctx.screening.isFinished).toBe(false);
    });

    it('конечная задача -> skipped без поиска; итог отправляется повторно (идемпотентно по dedupKey)', async () => {
        const ctx = build();
        ctx.screening.requestCancel(new Date());
        const result = await ctx.useCase.execute({ screeningId: 's1' });
        expect(result).toBe('skipped');
        expect(ctx.search.calls).toHaveLength(0);
        expect(ctx.notifier.finishedCalls).toHaveLength(1);
    });

    it('сбой записи в лист: вердикты сохранены, повтор дописывает их без повторной оценки', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a', 'b', 'c'])];
        const append = ctx.sheet.appendRows.bind(ctx.sheet);
        let failures = 1;
        ctx.sheet.appendRows = (target, rows) => {
            if (failures-- > 0) return Promise.reject(new Error('sheets 503'));
            return append(target, rows);
        };

        await expect(ctx.useCase.execute({ screeningId: 's1' })).rejects.toThrow('sheets 503');
        expect(ctx.evaluations.items).toHaveLength(3);
        expect(ctx.evaluations.items.filter((e) => e.isWritten)).toHaveLength(0);
        expect(ctx.screenings.items.get('s1')?.cursor.nextPage).toBe(0);

        expect(await ctx.useCase.execute({ screeningId: 's1' })).toBe('continued');
        expect(ctx.evaluator.batches.flat()).toHaveLength(3);
        expect(ctx.sheet.written).toHaveLength(3);
        const saved = ctx.screenings.items.get('s1');
        expect(saved?.counters).toMatchObject({ viewed: 3, evaluated: 3, matched: 3, written: 3 });
        expect(saved?.cursor.nextPage).toBe(1);
        expect(ctx.evaluations.items.filter((e) => e.isWritten)).toHaveLength(3);
    });

    it('сбой сохранения после записи в лист: повтор засчитывает записанные, не дублирует и не теряет вердикты', async () => {
        const ctx = build({ target: 5 });
        ctx.search.pages = [page(['a', 'b', 'c', 'd']), page(['e', 'f', 'g'])];
        const now = new Date('2026-12-09T10:00:00Z');
        ctx.screening.start(now);
        ctx.screening.recordEvaluation({ viewed: 4, evaluated: 4, matched: 4 });
        await ctx.evaluations.insertMany(
            ['a', 'b', 'c', 'd'].map((id) =>
                ResumeEvaluation.create({
                    screeningId: 's1',
                    resumeId: id,
                    resumeUrl: `https://hh.ru/resume/${id}`,
                    verdict: verdict('match'),
                    evaluatedAt: now,
                }),
            ),
        );
        ctx.sheet.written.push(
            ...['a', 'b', 'c', 'd'].map((id) => ({
                link: `https://hh.ru/resume/${id}`,
                summary: 'Саммари match.',
            })),
        );

        expect(await ctx.useCase.execute({ screeningId: 's1' })).toBe('continued');
        expect(ctx.evaluator.batches.flat()).toHaveLength(0);
        expect(ctx.screening.cursor.nextPage).toBe(1);
        expect(ctx.sheet.written).toHaveLength(4);
        expect(ctx.screenings.items.get('s1')?.counters).toMatchObject({
            viewed: 4,
            matched: 4,
            written: 4,
        });
        expect(ctx.evaluations.items.filter((e) => e.isWritten)).toHaveLength(4);

        expect(await ctx.useCase.execute({ screeningId: 's1' })).toBe('finished');
        expect(ctx.sheet.written).toHaveLength(5);
        expect(ctx.screening.outcome).toEqual({ kind: 'completed', reason: 'target_reached' });
    });

    it('HhInvalidParamsError не повторяется: failed/internal', async () => {
        const ctx = build();
        ctx.search.error = new HhInvalidParamsError('bad text');
        expect(await ctx.useCase.execute({ screeningId: 's1' })).toBe('finished');
        expect(ctx.screening.outcome).toEqual({ kind: 'failed', code: 'internal' });
    });

    it('задача завершена параллельно: итог не отправляется второй раз', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a'])];
        ctx.screenings.save = () => Promise.resolve(false);
        expect(await ctx.useCase.execute({ screeningId: 's1' })).toBe('skipped');
        expect(ctx.search.calls).toHaveLength(0);
    });

    it('несуществующая задача -> skipped', async () => {
        const ctx = build();
        expect(await ctx.useCase.execute({ screeningId: 'nope' })).toBe('skipped');
    });

    it('повтор шага после падения не дублирует ссылки, уже записанные на лист', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a', 'b'])];
        // первая попытка успела дописать строки на лист, но упала до сохранения прогресса
        ctx.sheet.written.push(
            { link: 'https://hh.ru/resume/a', summary: 'x' },
            { link: 'https://hh.ru/resume/b', summary: 'x' },
        );

        await ctx.useCase.execute({ screeningId: 's1' });

        expect(ctx.sheet.written).toHaveLength(2);
        expect(ctx.evaluator.batches.flat()).toHaveLength(0);
    });

    it('перечитывает колонку перед записью: появившуюся на листе ссылку не дублирует и засчитывает', async () => {
        const ctx = build();
        ctx.search.pages = [page(['a', 'b'])];
        const original = ctx.sheet.readColumn.bind(ctx.sheet);
        let reads = 0;
        ctx.sheet.readColumn = async (target, column) => {
            reads += 1;
            if (reads === 2)
                ctx.sheet.written.push({ link: 'https://hh.ru/resume/a', summary: '' });
            return original(target, column);
        };

        await ctx.useCase.execute({ screeningId: 's1' });

        expect(ctx.sheet.written.map((row) => row.link)).toEqual([
            'https://hh.ru/resume/a',
            'https://hh.ru/resume/b',
        ]);
        expect(ctx.screening.counters.written).toBe(2);
    });
});
