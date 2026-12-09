import { tool } from 'langchain';
import { type z } from 'zod';
import { type AgentRunContext, ToolResponseBudget } from '../../../../shared/agent-capability';
import { ArgumentInvalidError, BaseError } from '../../../../shared/errors';
import { ImageUnreadableError } from '../../../agent-files/contracts/read-attached-image.port';
import { type CancelScreeningUseCase } from '../../application/cancel-screening.use-case';
import {
    ActiveScreeningExistsError,
    HhAuthorizationLostError,
    HhDailyLimitError,
    RecruitingAccessDeniedError,
    RecruitingNotConfiguredError,
    SheetAccessDeniedError,
} from '../../application/errors';
import { type ExplainEvaluationUseCase } from '../../application/explain-evaluation.use-case';
import { type GetScreeningUseCase } from '../../application/get-screening.use-case';
import { type InspectSheetUseCase } from '../../application/inspect-sheet.use-case';
import { type PreviewSearchUseCase } from '../../application/preview-search.use-case';
import { type StartScreeningUseCase } from '../../application/start-screening.use-case';
import {
    HhAuthorizationLostError as DomainHhAuthorizationLostError,
    HhDailyLimitError as DomainHhDailyLimitError,
    InvalidScreeningPlanError,
    RecruitingNotConfiguredError as DomainRecruitingNotConfiguredError,
    ResumeNotEvaluatedError,
    ScreeningAlreadyFinishedError,
    ScreeningNotFoundError,
    SheetAccessDeniedError as DomainSheetAccessDeniedError,
    SheetNotFoundError,
    HhInvalidParamsError as DomainHhInvalidParamsError,
} from '../../domain/errors';
import { type ImageReaderPort } from '../../domain/ports/image-reader.port';
import { ScreeningCriteria } from '../../domain/screening-criteria';
import { SearchParams } from '../../domain/search-params';
import { SheetTarget } from '../../domain/sheet-target';
import {
    presentExplanation,
    presentInspection,
    presentPreview,
    presentScreening,
} from './present-recruiting';
import {
    CancelScreeningInput,
    ExplainResumeInput,
    InspectSheetInput,
    PreviewSearchInput,
    ReadPortraitImageInput,
    RECRUITING_TOOL_JSON_SCHEMAS,
    ScreeningStatusInput,
    StartScreeningInput,
    formatInputError,
} from './recruiting-tool-schemas';

/** Зависимости инструментов: use case'ы сами проверяют право `recruiting.screen` и настройку. */
export interface RecruitingToolsDeps {
    readonly inspectSheet: Pick<InspectSheetUseCase, 'execute'>;
    readonly previewSearch: Pick<PreviewSearchUseCase, 'execute'>;
    readonly imageReader: ImageReaderPort;
    readonly startScreening: Pick<StartScreeningUseCase, 'execute'>;
    readonly getScreening: Pick<GetScreeningUseCase, 'execute'>;
    readonly cancelScreening: Pick<CancelScreeningUseCase, 'execute'>;
    readonly explainEvaluation: Pick<ExplainEvaluationUseCase, 'execute'>;
    /** `recruitingConfig.toolResponseMaxChars`. */
    readonly responseMaxChars: number;
}

export const RECRUITING_TOOL_NAMES = [
    'inspect_sheet',
    'preview_search',
    'read_portrait_image',
    'start_screening',
    'screening_status',
    'cancel_screening',
    'explain_resume',
] as const;

const PORTRAIT_QUESTION =
    'Перепиши требования к кандидату дословно, без пересказа и сокращений: должность, опыт, навыки, образование, условия и всё остальное, что видно на изображении.';

const DESCRIPTIONS = {
    inspect_sheet:
        'Проверить Google-таблицу: доступ сервисного аккаунта, лист, колонки «Ссылка» и «Саммари». Вход: url. Ответ: target (передай его в start_screening как есть) и headersFound.',
    preview_search:
        'Предпросмотр поиска hh: сколько резюме найдено (found), сколько доступно к просмотру (available, не больше 2000) и до 5 примеров. Вход: search (параметры поиска hh).',
    read_portrait_image:
        'Прочитать портрет соискателя со скриншота: возвращает текст изображения дословно. Вход: fileId вложения-изображения.',
    start_screening:
        'Запустить отбор резюме фоном. Вызывай только после явного согласия пользователя на показанный план. Вход: title, search, criteria (mustHave, niceToHave, dealBreakers), target (1..200), maxViewed (необязательно, 1..2000), sheet (target из inspect_sheet). После успешного ответа сразу заверши ход.',
    screening_status:
        'Статус задачи отбора: номер, название, статус, итог, счётчики просмотрено/оценено/подошло/записано, ссылка на лист. Вход: number (необязательно, без него последняя задача).',
    cancel_screening:
        'Отменить задачу отбора. Вход: number (необязательно, без него последняя задача). Идущая задача остановится после текущей страницы.',
    explain_resume:
        'Объяснить решение по резюме: вердикт, балл, саммари, что не видно в выдаче, записано ли в таблицу. Вход: resumeUrlOrId, number (необязательно).',
} as const;

type Json = Record<string, unknown>;

function status(code: string, message: string, extra: Json = {}): Json {
    return { status: code, message, ...extra };
}

/** Доменные ошибки становятся текстами для модели; неизвестное пробрасывается. */
function explain(error: unknown): Json {
    if (error instanceof RecruitingAccessDeniedError) {
        return status(
            'access_denied',
            'Подбор резюме доступен по роли, у пользователя нет доступа: скажи, что нужно обратиться к администратору. Ничего не запускай.',
        );
    }
    if (
        error instanceof RecruitingNotConfiguredError ||
        error instanceof DomainRecruitingNotConfiguredError
    ) {
        return status('not_configured', 'Подбор резюме не настроен: скажи об этом пользователю.');
    }
    if (error instanceof SheetAccessDeniedError || error instanceof DomainSheetAccessDeniedError) {
        const email = error.serviceAccountEmail;
        return status(
            'sheet_access_denied',
            email === null
                ? 'Нет доступа к таблице: попроси пользователя поделиться таблицей (права Редактора) и прислать ссылку снова.'
                : `Нет доступа к таблице. Поделитесь таблицей с ${email} (права Редактора) и пришлите ссылку снова.`,
        );
    }
    if (error instanceof SheetNotFoundError) {
        return status('sheet_not_found', 'Таблица или лист не найдены: проверь ссылку.');
    }
    if (
        error instanceof HhAuthorizationLostError ||
        error instanceof DomainHhAuthorizationLostError
    ) {
        return status(
            'hh_auth_lost',
            'Токен hh недействителен. Скажи, что нужно обновить токен; не предлагайте запуск отбора.',
        );
    }
    if (error instanceof HhDailyLimitError || error instanceof DomainHhDailyLimitError) {
        return status(
            'hh_daily_limit',
            'Исчерпан дневной лимит поиска резюме hh: предложи повторить завтра.',
        );
    }
    if (
        error instanceof DomainHhInvalidParamsError ||
        isCode(error, 'RECRUITING_HH_INVALID_PARAMS')
    ) {
        return status(
            'hh_invalid_params',
            `hh отклонил параметры поиска: ${(error as Error).message}. Поправь фильтры.`,
        );
    }
    if (error instanceof ActiveScreeningExistsError) {
        return status(
            'active_screening_exists',
            `У пользователя уже идёт задача №${String(error.number)}. Новую не запускай: предложи дождаться её или отменить.`,
            { number: error.number },
        );
    }
    if (error instanceof InvalidScreeningPlanError) {
        return status('invalid_plan', error.message, { violations: error.violations });
    }
    if (error instanceof ScreeningNotFoundError) {
        return status('screening_not_found', error.message);
    }
    if (error instanceof ScreeningAlreadyFinishedError) {
        return status(
            'already_finished',
            `Задача №${String(error.number)} уже завершена, отменять нечего.`,
            { number: error.number },
        );
    }
    if (error instanceof ResumeNotEvaluatedError) {
        return status('resume_not_evaluated', error.message);
    }
    if (error instanceof ImageUnreadableError) {
        return status(
            'image_unreadable',
            'Изображение прочитать не удалось: попроси пользователя прислать портрет текстом.',
        );
    }
    if (error instanceof ArgumentInvalidError) return status('invalid_input', error.message);
    throw error;
}

function isCode(error: unknown, code: string): boolean {
    return error instanceof BaseError && error.code === code;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- tool() generics are inferred per tool
export function createRecruitingTools(deps: RecruitingToolsDeps, ctx: AgentRunContext) {
    const userId = ctx.userId;

    /** Разбор входа, выполнение, перевод ошибок и укладка в предел объёма. */
    async function run<S extends z.ZodType>(
        raw: unknown,
        schema: S,
        execute: (args: z.infer<S>) => Promise<unknown>,
    ): Promise<string> {
        const parsed = schema.safeParse(raw);
        if (!parsed.success) {
            return ToolResponseBudget.fit(formatInputError(parsed.error), deps.responseMaxChars);
        }
        try {
            return ToolResponseBudget.fit(await execute(parsed.data), deps.responseMaxChars);
        } catch (error) {
            return ToolResponseBudget.fit(explain(error), deps.responseMaxChars);
        }
    }

    const inspectSheet = tool(
        (raw: unknown) =>
            run(raw, InspectSheetInput, async (args) =>
                presentInspection(await deps.inspectSheet.execute({ userId, url: args.url })),
            ),
        {
            name: 'inspect_sheet',
            description: DESCRIPTIONS.inspect_sheet,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.inspect_sheet,
        },
    );

    const previewSearch = tool(
        (raw: unknown) =>
            run(raw, PreviewSearchInput, async (args) =>
                presentPreview(
                    await deps.previewSearch.execute({
                        userId,
                        search: SearchParams.create(args.search),
                    }),
                ),
            ),
        {
            name: 'preview_search',
            description: DESCRIPTIONS.preview_search,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.preview_search,
        },
    );

    const readPortraitImage = tool(
        (raw: unknown) =>
            run(raw, ReadPortraitImageInput, async (args) => ({
                text: await deps.imageReader.read(ctx, args.fileId, PORTRAIT_QUESTION),
            })),
        {
            name: 'read_portrait_image',
            description: DESCRIPTIONS.read_portrait_image,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.read_portrait_image,
        },
    );

    const startScreening = tool(
        (raw: unknown) =>
            run(raw, StartScreeningInput, async (args) => {
                const started = await deps.startScreening.execute({
                    userId,
                    sessionId: ctx.threadId,
                    plan: {
                        title: args.title,
                        search: SearchParams.create(args.search),
                        criteria: ScreeningCriteria.create(args.criteria),
                        target: args.target,
                        ...(args.maxViewed === undefined ? {} : { maxViewed: args.maxViewed }),
                        sheet: SheetTarget.create(args.sheet),
                    },
                });
                return {
                    status: 'started',
                    number: started.number,
                    message: `Задача №${String(started.number)} запущена и работает в фоне. Завершите ход: скажи пользователю номер задачи и что итог придёт в чат; не жди результата и не опрашивай статус.`,
                };
            }),
        {
            name: 'start_screening',
            description: DESCRIPTIONS.start_screening,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.start_screening,
        },
    );

    const screeningStatus = tool(
        (raw: unknown) =>
            run(raw, ScreeningStatusInput, async (args) =>
                presentScreening(
                    await deps.getScreening.execute({
                        userId,
                        ...(args.number === undefined ? {} : { number: args.number }),
                    }),
                ),
            ),
        {
            name: 'screening_status',
            description: DESCRIPTIONS.screening_status,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.screening_status,
        },
    );

    const cancelScreening = tool(
        (raw: unknown) =>
            run(raw, CancelScreeningInput, async (args) =>
                presentScreening(
                    await deps.cancelScreening.execute({
                        userId,
                        ...(args.number === undefined ? {} : { number: args.number }),
                    }),
                ),
            ),
        {
            name: 'cancel_screening',
            description: DESCRIPTIONS.cancel_screening,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.cancel_screening,
        },
    );

    const explainResume = tool(
        (raw: unknown) =>
            run(raw, ExplainResumeInput, async (args) =>
                presentExplanation(
                    await deps.explainEvaluation.execute({
                        userId,
                        ...(args.number === undefined ? {} : { number: args.number }),
                        resumeUrlOrId: args.resumeUrlOrId,
                    }),
                ),
            ),
        {
            name: 'explain_resume',
            description: DESCRIPTIONS.explain_resume,
            schema: RECRUITING_TOOL_JSON_SCHEMAS.explain_resume,
        },
    );

    return {
        inspectSheet,
        previewSearch,
        readPortraitImage,
        startScreening,
        screeningStatus,
        cancelScreening,
        explainResume,
    };
}
