import {
    ConflictError,
    ArgumentInvalidError,
    NotFoundError,
    BaseError,
} from '../../../shared/errors';

export const RecruitingApplicationErrorCode = {
    AccessDenied: 'RECRUITING_ACCESS_DENIED',
    NotConfigured: 'RECRUITING_NOT_CONFIGURED',
    SheetAccessDenied: 'RECRUITING_SHEET_ACCESS_DENIED',
    SheetNotFound: 'RECRUITING_SHEET_NOT_FOUND',
    HhAuthorizationLost: 'RECRUITING_HH_AUTHORIZATION_LOST',
    HhInvalidParams: 'RECRUITING_HH_INVALID_PARAMS',
    HhDailyLimit: 'RECRUITING_HH_DAILY_LIMIT',
    ActiveScreeningExists: 'RECRUITING_ACTIVE_SCREENING_EXISTS',
} as const;

export class RecruitingAccessDeniedError extends BaseError {
    readonly code: string = RecruitingApplicationErrorCode.AccessDenied;

    constructor() {
        super('Подбор резюме доступен по роли, обратитесь к администратору');
    }
}

export class RecruitingNotConfiguredError extends BaseError {
    readonly code: string = RecruitingApplicationErrorCode.NotConfigured;

    constructor() {
        super('Подбор резюме не настроен');
    }
}

/** Нет доступа к таблице: нужно дать сервисному аккаунту права Редактора. */
export class SheetAccessDeniedError extends BaseError {
    readonly code: string = RecruitingApplicationErrorCode.SheetAccessDenied;

    constructor(readonly serviceAccountEmail: string | null) {
        super(
            serviceAccountEmail === null
                ? 'Нет доступа к таблице'
                : `Нет доступа к таблице: дайте ${serviceAccountEmail} права Редактора`,
        );
    }
}

export class SheetNotFoundError extends NotFoundError {
    override readonly code: string = RecruitingApplicationErrorCode.SheetNotFound;

    constructor() {
        super('Таблица не найдена');
    }
}

export class HhAuthorizationLostError extends BaseError {
    readonly code: string = RecruitingApplicationErrorCode.HhAuthorizationLost;

    constructor() {
        super('Токен hh недействителен');
    }
}

export class HhInvalidParamsError extends ArgumentInvalidError {
    override readonly code: string = RecruitingApplicationErrorCode.HhInvalidParams;
}

export class HhDailyLimitError extends BaseError {
    readonly code: string = RecruitingApplicationErrorCode.HhDailyLimit;

    constructor() {
        super('Исчерпан дневной лимит поиска резюме hh');
    }
}

export class ActiveScreeningExistsError extends ConflictError {
    override readonly code: string = RecruitingApplicationErrorCode.ActiveScreeningExists;

    constructor(readonly number: number) {
        super(`Идёт задача №${String(number)}`);
    }
}
