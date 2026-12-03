import { BaseError } from '../../../shared/errors/base.error';

export const CatalogEditErrorCode = {
    Validation: 'CATALOG_EDIT_VALIDATION',
    Forbidden: 'CATALOG_EDIT_FORBIDDEN',
    Conflict: 'CATALOG_EDIT_CONFLICT',
    Duplicate: 'CATALOG_EDIT_DUPLICATE',
    EntityInUse: 'CATALOG_ENTITY_IN_USE',
    RecordNotFound: 'CATALOG_RECORD_NOT_FOUND',
    OfferNotFound: 'CATALOG_OFFER_NOT_FOUND',
    PriceNotFound: 'CATALOG_PRICE_NOT_FOUND',
    ExamNotFound: 'CATALOG_EXAM_NOT_FOUND',
    EntityNotFound: 'CATALOG_ENTITY_NOT_FOUND',
} as const;

/** Нарушение правил данных: перечень ошибок по полям (400). */
export class CatalogEditValidationError extends BaseError {
    readonly code = CatalogEditErrorCode.Validation;

    constructor(readonly fieldErrors: Readonly<Record<string, string>>) {
        super(`Ошибки валидации: ${Object.keys(fieldErrors).join(', ')}`);
    }
}

/** Устаревшая версия сущности (409). */
export class CatalogEditConflictError extends BaseError {
    readonly code = CatalogEditErrorCode.Conflict;

    constructor(
        readonly expectedVersion: number,
        readonly actualVersion?: number,
        /** Актуальная сущность для ответа 409 (кладёт use case после отката). */
        readonly entity?: unknown,
    ) {
        super(
            `Версия устарела: ожидалась ${String(expectedVersion)}` +
                (actualVersion === undefined ? '' : `, актуальная ${String(actualVersion)}`),
        );
    }
}

/** Нарушение уникальности: вариант, цена, испытание, организация, проект, код (409). */
export class CatalogEditDuplicateError extends BaseError {
    readonly code = CatalogEditErrorCode.Duplicate;

    constructor(readonly what: string) {
        super(`Дубликат: ${what}`);
    }
}

/** Удаление сущности, на которую есть ссылки (409). */
export class CatalogEntityInUseError extends BaseError {
    readonly code = CatalogEditErrorCode.EntityInUse;

    constructor(
        readonly entity: string,
        readonly usageCount: number,
    ) {
        super(`${entity} используется: ссылок ${String(usageCount)}`);
    }
}

/** Нет права `catalog.edit` (403). */
export class CatalogEditForbiddenError extends BaseError {
    readonly code = CatalogEditErrorCode.Forbidden;

    constructor() {
        super('Нет права catalog.edit');
    }
}

export class CatalogRecordNotFoundError extends BaseError {
    readonly code = CatalogEditErrorCode.RecordNotFound;

    constructor(readonly sourceId: string) {
        super(`Запись ${sourceId} не найдена`);
    }
}

export class CatalogOfferNotFoundError extends BaseError {
    readonly code = CatalogEditErrorCode.OfferNotFound;

    constructor(readonly offerId: string) {
        super(`Вариант ${offerId} не найден`);
    }
}

export class CatalogPriceNotFoundError extends BaseError {
    readonly code = CatalogEditErrorCode.PriceNotFound;

    constructor(readonly priceId: string) {
        super(`Цена ${priceId} не найдена`);
    }
}

export class CatalogExamNotFoundError extends BaseError {
    readonly code = CatalogEditErrorCode.ExamNotFound;

    constructor(readonly examId: string) {
        super(`Испытание ${examId} не найдено`);
    }
}

/** Организация, проект или значение справочника не найдены (404). */
export class CatalogEntityNotFoundError extends BaseError {
    readonly code = CatalogEditErrorCode.EntityNotFound;

    constructor(
        readonly entity: string,
        readonly id: string,
    ) {
        super(`${entity} ${id} не найдена`);
    }
}
