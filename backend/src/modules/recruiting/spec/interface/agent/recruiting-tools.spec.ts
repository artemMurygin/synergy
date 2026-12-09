import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { ImageUnreadableError } from '../../../../agent-files/contracts/read-attached-image.port';
import {
    ActiveScreeningExistsError,
    HhAuthorizationLostError,
    HhDailyLimitError,
    HhInvalidParamsError,
    RecruitingAccessDeniedError,
    RecruitingNotConfiguredError,
    SheetAccessDeniedError,
} from '../../../application/errors';
import {
    InvalidScreeningPlanError,
    InvalidSearchParamsError,
    ResumeNotEvaluatedError,
    ScreeningAlreadyFinishedError,
    ScreeningNotFoundError,
    SheetNotFoundError,
} from '../../../domain/errors';
import { type SearchParams } from '../../../domain/search-params';
import { SheetTarget } from '../../../domain/sheet-target';
import { ResumeVerdict } from '../../../domain/resume-verdict';
import {
    RECRUITING_TOOL_NAMES,
    createRecruitingTools,
    type RecruitingToolsDeps,
} from '../../../interface/agent/recruiting-tools';

const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

const target = SheetTarget.create({
    spreadsheetId: 'sheet-1',
    sheetId: 0,
    sheetTitle: 'Лист1',
    linkColumn: 'A',
    summaryColumn: 'B',
    createHeaders: false,
});

const VIEW = {
    number: 42,
    title: 'Python-разработчики',
    status: 'running' as const,
    outcome: null,
    counters: { viewed: 100, evaluated: 90, matched: 12, written: 10 },
    target: 50,
    maxViewed: 1000,
    sheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit#gid=0',
};

function makeDeps(): {
    deps: RecruitingToolsDeps;
    mocks: Record<
        'inspect' | 'preview' | 'read' | 'start' | 'get' | 'cancel' | 'explain',
        ReturnType<typeof vi.fn>
    >;
} {
    const mocks = {
        inspect: vi.fn().mockResolvedValue({ target, headersFound: true }),
        preview: vi.fn().mockResolvedValue({
            found: 3500,
            available: 2000,
            samples: [{ title: 'Python', area: 'Москва', experienceMonths: 36 }],
        }),
        read: vi.fn().mockResolvedValue('Требования: Python, SQL'),
        start: vi.fn().mockResolvedValue({ screeningId: 's-1', number: 42 }),
        get: vi.fn().mockResolvedValue(VIEW),
        cancel: vi
            .fn()
            .mockResolvedValue({ ...VIEW, status: 'cancelled', outcome: { kind: 'cancelled' } }),
        explain: vi.fn().mockResolvedValue({
            verdict: ResumeVerdict.create({
                decision: 'match',
                score: 8,
                summary: 'Подходит',
                unverifiable: ['английский'],
            }),
            written: true,
        }),
    };
    const deps = {
        inspectSheet: { execute: mocks.inspect },
        previewSearch: { execute: mocks.preview },
        imageReader: { read: mocks.read },
        startScreening: { execute: mocks.start },
        getScreening: { execute: mocks.get },
        cancelScreening: { execute: mocks.cancel },
        explainEvaluation: { execute: mocks.explain },
        responseMaxChars: 12000,
    } as unknown as RecruitingToolsDeps;
    return { deps, mocks };
}

async function call(
    deps: RecruitingToolsDeps,
    name: keyof ReturnType<typeof createRecruitingTools>,
    input: unknown,
): Promise<Record<string, unknown>> {
    const tools = createRecruitingTools(deps, ctx);
    const out = await (tools[name] as { invoke(i: unknown): Promise<string> }).invoke(input);
    return JSON.parse(out) as Record<string, unknown>;
}

const PLAN = {
    title: 'Python-разработчики',
    search: { text: 'python', area: 1 },
    criteria: { mustHave: ['Python'], niceToHave: ['SQL'], dealBreakers: [] },
    target: 50,
    sheet: {
        spreadsheetId: 'sheet-1',
        sheetId: 0,
        sheetTitle: 'Лист1',
        linkColumn: 'A',
        summaryColumn: 'B',
        createHeaders: false,
    },
};

describe('recruiting tools', () => {
    it('registers the seven tools under their names', () => {
        const { deps } = makeDeps();
        const tools = createRecruitingTools(deps, ctx);

        expect(
            Object.values(tools)
                .map((t) => t.name)
                .sort(),
        ).toEqual([...RECRUITING_TOOL_NAMES].sort());
        expect([...RECRUITING_TOOL_NAMES]).toEqual([
            'inspect_sheet',
            'preview_search',
            'read_portrait_image',
            'start_screening',
            'screening_status',
            'cancel_screening',
            'explain_resume',
        ]);
    });

    describe('inspect_sheet', () => {
        it('passes userId from the run context and returns the target', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'inspectSheet', { url: 'https://docs.google.com/x' });

            expect(mocks.inspect).toHaveBeenCalledWith({
                userId: 'u-1',
                url: 'https://docs.google.com/x',
            });
            expect(result.headersFound).toBe(true);
            expect(result.target).toMatchObject({
                spreadsheetId: 'sheet-1',
                linkColumn: 'A',
                summaryColumn: 'B',
            });
        });

        it('asks to share the sheet with the service account', async () => {
            const { deps, mocks } = makeDeps();
            mocks.inspect.mockRejectedValue(
                new SheetAccessDeniedError('bot@proj.iam.gserviceaccount.com'),
            );

            const result = await call(deps, 'inspectSheet', { url: 'u' });

            expect(result.status).toBe('sheet_access_denied');
            expect(result.message).toContain('Поделитесь');
            expect(result.message).toContain('bot@proj.iam.gserviceaccount.com');
        });

        it('reports a missing sheet', async () => {
            const { deps, mocks } = makeDeps();
            mocks.inspect.mockRejectedValue(new SheetNotFoundError('нет'));

            expect((await call(deps, 'inspectSheet', { url: 'u' })).status).toBe('sheet_not_found');
        });

        it('rejects input without url', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'inspectSheet', {});

            expect(result.status).toBe('invalid_input');
            expect(mocks.inspect).not.toHaveBeenCalled();
        });
    });

    describe('preview_search', () => {
        it('builds SearchParams and returns found, available and samples', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'previewSearch', {
                search: { text: 'python', area: 1 },
            });

            const input = mocks.preview.mock.calls[0]?.[0] as {
                userId: string;
                search: SearchParams;
            };
            expect(input.userId).toBe('u-1');
            expect(input.search.toRecord()).toEqual({ text: 'python', area: 1 });
            expect(result.found).toBe(3500);
            expect(result.available).toBe(2000);
            expect(result.samples).toHaveLength(1);
        });

        it('turns an unknown search key into a message with the allowed list', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'previewSearch', { search: { page: 3 } });

            expect(result.status).toBe('invalid_input');
            expect(String(result.message)).toContain('Допустимые');
            expect(mocks.preview).not.toHaveBeenCalled();
        });

        it('says the hh token is invalid and not to offer a start', async () => {
            const { deps, mocks } = makeDeps();
            mocks.preview.mockRejectedValue(new HhAuthorizationLostError());

            const result = await call(deps, 'previewSearch', { search: { text: 'a' } });

            expect(result.status).toBe('hh_auth_lost');
            expect(String(result.message)).toContain('Токен hh недействителен');
            expect(String(result.message)).toContain('не предлагайте запуск');
        });

        it('passes the hh message about invalid params', async () => {
            const { deps, mocks } = makeDeps();
            mocks.preview.mockRejectedValue(new HhInvalidParamsError('area: неверное значение'));

            const result = await call(deps, 'previewSearch', { search: { text: 'a' } });

            expect(result.status).toBe('hh_invalid_params');
            expect(result.message).toContain('area: неверное значение');
        });

        it('reports the daily limit', async () => {
            const { deps, mocks } = makeDeps();
            mocks.preview.mockRejectedValue(new HhDailyLimitError());

            expect((await call(deps, 'previewSearch', { search: { text: 'a' } })).status).toBe(
                'hh_daily_limit',
            );
        });
    });

    describe('role and configuration', () => {
        it.each([
            ['inspectSheet', 'inspect', { url: 'u' }],
            ['previewSearch', 'preview', { search: { text: 'a' } }],
            ['startScreening', 'start', PLAN],
            ['screeningStatus', 'get', {}],
            ['cancelScreening', 'cancel', {}],
            ['explainResume', 'explain', { resumeUrlOrId: 'abc' }],
        ] as const)('%s tells that the role is missing', async (name, mock, input) => {
            const { deps, mocks } = makeDeps();
            mocks[mock].mockRejectedValue(new RecruitingAccessDeniedError());

            const result = await call(deps, name, input);

            expect(result.status).toBe('access_denied');
            expect(String(result.message).toLowerCase()).toContain('доступен по роли');
            expect(String(result.message)).toContain('администратору');
        });

        it('tells that recruiting is not configured', async () => {
            const { deps, mocks } = makeDeps();
            mocks.preview.mockRejectedValue(new RecruitingNotConfiguredError());

            const result = await call(deps, 'previewSearch', { search: { text: 'a' } });

            expect(result.status).toBe('not_configured');
            expect(String(result.message).toLowerCase()).toContain('не настроен');
        });

        it('does not call the portrait reader when the image cannot be used, and does not leak unknown errors', async () => {
            const { deps, mocks } = makeDeps();
            mocks.get.mockRejectedValue(new Error('boom'));

            await expect(call(deps, 'screeningStatus', {})).rejects.toThrow('boom');
        });
    });

    describe('read_portrait_image', () => {
        it('reads the portrait verbatim through the reader with the run context', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'readPortraitImage', { fileId: 'f-1' });

            expect(mocks.read).toHaveBeenCalledTimes(1);
            const [passedCtx, fileId, question] = mocks.read.mock.calls[0] as [
                AgentRunContext,
                string,
                string,
            ];
            expect(passedCtx).toBe(ctx);
            expect(fileId).toBe('f-1');
            expect(question.toLowerCase()).toContain('перепиши требования к кандидату дословно');
            expect(result.text).toBe('Требования: Python, SQL');
        });

        it('asks for the text when the image cannot be read', async () => {
            const { deps, mocks } = makeDeps();
            mocks.read.mockRejectedValue(new ImageUnreadableError('нечитаемо'));

            const result = await call(deps, 'readPortraitImage', { fileId: 'f-1' });

            expect(result.status).toBe('image_unreadable');
            expect(String(result.message)).toContain('текстом');
        });
    });

    describe('start_screening', () => {
        it('passes userId and threadId from the run context and tells to end the turn', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'startScreening', PLAN);

            const input = mocks.start.mock.calls[0]?.[0] as {
                userId: string;
                sessionId: string;
                plan: {
                    title: string;
                    target: number;
                    maxViewed?: number;
                    search: SearchParams;
                    sheet: SheetTarget;
                };
            };
            expect(input.userId).toBe('u-1');
            expect(input.sessionId).toBe('t-1');
            expect(input.plan.title).toBe('Python-разработчики');
            expect(input.plan.target).toBe(50);
            expect(input.plan.maxViewed).toBeUndefined();
            expect(input.plan.search.toRecord()).toEqual({ text: 'python', area: 1 });
            expect(input.plan.sheet.spreadsheetId).toBe('sheet-1');
            expect(result.status).toBe('started');
            expect(result.number).toBe(42);
            expect(String(result.message)).toContain('Завершите ход');
        });

        it('passes maxViewed when given', async () => {
            const { deps, mocks } = makeDeps();

            await call(deps, 'startScreening', { ...PLAN, maxViewed: 500 });

            expect(
                (mocks.start.mock.calls[0]?.[0] as { plan: { maxViewed: number } }).plan.maxViewed,
            ).toBe(500);
        });

        it('reports the active screening number', async () => {
            const { deps, mocks } = makeDeps();
            mocks.start.mockRejectedValue(new ActiveScreeningExistsError(42));

            const result = await call(deps, 'startScreening', PLAN);

            expect(result.status).toBe('active_screening_exists');
            expect(String(result.message)).toContain('уже идёт');
            expect(String(result.message)).toContain('№42');
        });

        it('lists the violations of the plan', async () => {
            const { deps, mocks } = makeDeps();
            mocks.start.mockRejectedValue(
                new InvalidScreeningPlanError(['target: целое в диапазоне 1..200']),
            );

            const result = await call(deps, 'startScreening', { ...PLAN, target: 500 });

            expect(result.status).toBe('invalid_plan');
            expect(result.violations).toEqual(['target: целое в диапазоне 1..200']);
        });

        it('rejects a plan without the sheet before the use case', async () => {
            const { deps, mocks } = makeDeps();
            const { sheet: _sheet, ...withoutSheet } = PLAN;

            const result = await call(deps, 'startScreening', withoutSheet);

            expect(result.status).toBe('invalid_input');
            expect(mocks.start).not.toHaveBeenCalled();
        });

        it('turns invalid search params and criteria into a message', async () => {
            const { deps, mocks } = makeDeps();

            const unknownKey = await call(deps, 'startScreening', {
                ...PLAN,
                search: { per_page: 5 },
            });
            expect(unknownKey.status).toBe('invalid_input');
            expect(String(unknownKey.message)).toContain('Допустимые');

            const emptyCriteria = await call(deps, 'startScreening', {
                ...PLAN,
                criteria: { mustHave: [], niceToHave: [], dealBreakers: [] },
            });
            expect(emptyCriteria.status).toBe('invalid_input');
            expect(mocks.start).not.toHaveBeenCalled();
        });

        it('maps InvalidSearchParamsError raised by a use case', async () => {
            const { deps, mocks } = makeDeps();
            mocks.start.mockRejectedValue(new InvalidSearchParamsError('Недопустимые параметры'));

            expect((await call(deps, 'startScreening', PLAN)).status).toBe('invalid_input');
        });
    });

    describe('screening_status', () => {
        it('returns the view of the latest screening without a number', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'screeningStatus', {});

            expect(mocks.get).toHaveBeenCalledWith({ userId: 'u-1' });
            expect(result.number).toBe(42);
            expect(result.counters).toEqual({
                viewed: 100,
                evaluated: 90,
                matched: 12,
                written: 10,
            });
            expect(result.sheetUrl).toContain('sheet-1');
        });

        it('passes the number', async () => {
            const { deps, mocks } = makeDeps();

            await call(deps, 'screeningStatus', { number: 7 });

            expect(mocks.get).toHaveBeenCalledWith({ userId: 'u-1', number: 7 });
        });

        it('says not found for a foreign or missing screening', async () => {
            const { deps, mocks } = makeDeps();
            mocks.get.mockRejectedValue(new ScreeningNotFoundError(9));

            expect((await call(deps, 'screeningStatus', { number: 9 })).status).toBe(
                'screening_not_found',
            );
        });
    });

    describe('cancel_screening', () => {
        it('cancels and returns the view', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'cancelScreening', { number: 42 });

            expect(mocks.cancel).toHaveBeenCalledWith({ userId: 'u-1', number: 42 });
            expect(result.status).toBe('cancelled');
        });

        it('says the screening is already finished', async () => {
            const { deps, mocks } = makeDeps();
            mocks.cancel.mockRejectedValue(new ScreeningAlreadyFinishedError(42));

            const result = await call(deps, 'cancelScreening', {});

            expect(result.status).toBe('already_finished');
            expect(String(result.message)).toContain('№42');
        });
    });

    describe('explain_resume', () => {
        it('returns the verdict and the written flag', async () => {
            const { deps, mocks } = makeDeps();

            const result = await call(deps, 'explainResume', {
                number: 42,
                resumeUrlOrId: 'https://hh.ru/resume/abc123',
            });

            expect(mocks.explain).toHaveBeenCalledWith({
                userId: 'u-1',
                number: 42,
                resumeUrlOrId: 'https://hh.ru/resume/abc123',
            });
            expect(result.decision).toBe('match');
            expect(result.score).toBe(8);
            expect(result.summary).toBe('Подходит');
            expect(result.unverifiable).toEqual(['английский']);
            expect(result.written).toBe(true);
        });

        it('says the resume was not evaluated', async () => {
            const { deps, mocks } = makeDeps();
            mocks.explain.mockRejectedValue(new ResumeNotEvaluatedError('abc'));

            expect((await call(deps, 'explainResume', { resumeUrlOrId: 'abc' })).status).toBe(
                'resume_not_evaluated',
            );
        });
    });
});
