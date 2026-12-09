import {
    ArgumentInvalidError,
    ConflictError,
    InternalError,
    NotFoundError,
} from '../../../shared/errors';

export const RecruitingErrorCode = {
    InvalidSearchParams: 'RECRUITING_INVALID_SEARCH_PARAMS',
    InvalidCriteria: 'RECRUITING_INVALID_CRITERIA',
    InvalidPlan: 'RECRUITING_INVALID_PLAN',
    InvalidSheetTarget: 'RECRUITING_INVALID_SHEET_TARGET',
    InvalidSheetLink: 'RECRUITING_INVALID_SHEET_LINK',
    InvalidVerdict: 'RECRUITING_INVALID_VERDICT',
    InvalidSearchItem: 'RECRUITING_INVALID_SEARCH_ITEM',
    InvalidCounters: 'RECRUITING_INVALID_COUNTERS',
    ScreeningAlreadyFinished: 'RECRUITING_SCREENING_ALREADY_FINISHED',
    InvalidScreeningTransition: 'RECRUITING_INVALID_SCREENING_TRANSITION',
    HhAuthorizationLost: 'RECRUITING_HH_AUTHORIZATION_LOST',
    HhDailyLimit: 'RECRUITING_HH_DAILY_LIMIT',
    HhInvalidParams: 'RECRUITING_HH_INVALID_PARAMS',
    HhTemporary: 'RECRUITING_HH_TEMPORARY',
    NotConfigured: 'RECRUITING_NOT_CONFIGURED',
    SheetAccessDenied: 'RECRUITING_SHEET_ACCESS_DENIED',
    SheetNotFound: 'RECRUITING_SHEET_NOT_FOUND',
    TransientStep: 'RECRUITING_TRANSIENT_STEP',
} as const;

export class InvalidSearchParamsError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidSearchParams;
}

export class InvalidScreeningCriteriaError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidCriteria;
}

export class InvalidScreeningPlanError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidPlan;

    constructor(readonly violations: string[]) {
        super(`Некорректный план отбора: ${violations.join('; ')}`);
    }
}

export class InvalidSheetTargetError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidSheetTarget;
}

export class InvalidSheetLinkError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidSheetLink;
}

export class InvalidResumeVerdictError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidVerdict;
}

export class InvalidSearchItemError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidSearchItem;
}

export class InvalidScreeningCountersError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.InvalidCounters;
}

/** Задача уже в конечном статусе: отмена, повторное завершение и т.п. */
export class ScreeningAlreadyFinishedError extends ConflictError {
    override readonly code: string = RecruitingErrorCode.ScreeningAlreadyFinished;

    constructor(readonly number: number) {
        super(`Задача №${String(number)} уже завершена`);
    }
}

export class InvalidScreeningTransitionError extends ConflictError {
    override readonly code: string = RecruitingErrorCode.InvalidScreeningTransition;
}

/** Нет доступа к таблице: нужно дать сервисному аккаунту права Редактора. */
export class SheetAccessDeniedError extends ConflictError {
    override readonly code: string = RecruitingErrorCode.SheetAccessDenied;

    constructor(readonly serviceAccountEmail: string | null) {
        super(
            serviceAccountEmail === null
                ? 'Нет доступа к таблице'
                : `Нет доступа к таблице: дайте ${serviceAccountEmail} права Редактора`,
        );
    }
}

export class SheetNotFoundError extends NotFoundError {
    override readonly code: string = RecruitingErrorCode.SheetNotFound;
}

/** Временный сбой шага: процессор повторяет шаг с backoff. */
export class TransientStepError extends InternalError {
    override readonly code: string = RecruitingErrorCode.TransientStep;
}

/** hh отклонил токен (истёк, отозван, недействителен). Автоматически не повторяется. */
export class HhAuthorizationLostError extends InternalError {
    override readonly code: string = RecruitingErrorCode.HhAuthorizationLost;
}

/** Исчерпан дневной лимит поиска резюме hh. Автоматически не повторяется. */
export class HhDailyLimitError extends InternalError {
    override readonly code: string = RecruitingErrorCode.HhDailyLimit;
}

/** hh отклонил параметры поиска; сообщение — текст hh. */
export class HhInvalidParamsError extends ArgumentInvalidError {
    override readonly code: string = RecruitingErrorCode.HhInvalidParams;
}

/** Временный сбой hh (5xx, сеть) после исчерпания повторов. */
export class HhTemporaryError extends InternalError {
    override readonly code: string = RecruitingErrorCode.HhTemporary;
}

/** Подбор резюме не настроен (нет токена, HH_USER_AGENT или ключа Google). */
export class RecruitingNotConfiguredError extends InternalError {
    override readonly code: string = RecruitingErrorCode.NotConfigured;

    constructor(message = 'Подбор резюме не настроен') {
        super(message);
    }
}

/** Задача не найдена; чужая задача неотличима от отсутствующей. */
export class ScreeningNotFoundError extends NotFoundError {
    override readonly code: string = 'RECRUITING_SCREENING_NOT_FOUND';

    constructor(readonly number: number | null = null) {
        super(number === null ? 'У вас нет задач отбора' : `Задача №${String(number)} не найдена`);
    }
}

/** Резюме не оценивалось в этой задаче. */
export class ResumeNotEvaluatedError extends NotFoundError {
    override readonly code: string = 'RECRUITING_RESUME_NOT_EVALUATED';

    constructor(readonly resumeRef: string) {
        super(`Резюме ${resumeRef} не оценивалось в этой задаче`);
    }
}
