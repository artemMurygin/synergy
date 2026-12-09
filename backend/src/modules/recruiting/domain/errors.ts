import { ArgumentInvalidError, ConflictError } from '../../../shared/errors';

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
