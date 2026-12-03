import { BaseError } from '../../../shared/errors/base.error';
import type { TableCounts } from './catalog-plan';

/** Блокирующая ошибка валидации плана (D8). */
export interface CatalogValidationError {
    readonly rule: string;
    readonly message: string;
    readonly sourceIds: readonly string[];
}

/** В листе нет обязательных колонок (по ID поля или заголовку). */
export class MissingColumnsError extends Error {
    constructor(
        readonly sheet: string,
        readonly columns: readonly string[],
    ) {
        super(`лист ${sheet}: нет колонок ${columns.join(', ')}`);
        this.name = 'MissingColumnsError';
    }
}

/** План не прошёл валидацию. Отчёт прогона лежит внутри (тип уточняет слой отчёта). */
export class CatalogValidationFailedError<TReport = unknown> extends Error {
    constructor(
        readonly errors: readonly CatalogValidationError[],
        readonly report: TReport,
    ) {
        super(`Валидация каталога не пройдена: ошибок ${String(errors.length)}`);
        this.name = 'CatalogValidationFailedError';
    }
}

/** Таблицы каталога не пусты, а --replace не указан. */
export class CatalogNotEmptyError extends Error {
    constructor(readonly counts: Partial<Record<keyof TableCounts, number>>) {
        const filled = Object.entries(counts)
            .filter(([, count]) => count > 0)
            .map(([table, count]) => `${table} ${String(count)}`)
            .join(', ');
        super(`Таблицы каталога не пусты: ${filled}. Для перезаливки запустите с --replace`);
        this.name = 'CatalogNotEmptyError';
    }
}

/** --replace затёр бы ручные правки редактора каталога; нужен --overwrite-edits. */
export class CatalogHasManualEditsError extends Error {
    constructor(readonly count: number) {
        super(
            `В каталоге есть ручные правки редактора (отметок: ${String(count)}). Перезаливка их сотрёт; для подтверждения запустите с --replace --overwrite-edits`,
        );
        this.name = 'CatalogHasManualEditsError';
    }
}

/** Длина вектора модели не совпадает с vector(1536). */
export class EmbeddingDimensionMismatchError extends Error {
    constructor(
        readonly model: string,
        readonly length: number,
        readonly expected = 1536,
    ) {
        super(
            `Модель ${model} вернула вектор длиной ${String(length)}, ожидалось ${String(expected)}`,
        );
        this.name = 'EmbeddingDimensionMismatchError';
    }
}

/** Запрос к провайдеру эмбеддингов не удался после повторов. */
export class EmbeddingRequestError extends Error {
    constructor(
        message: string,
        readonly status: number | null,
        readonly retryable: boolean,
    ) {
        super(message);
        this.name = 'EmbeddingRequestError';
    }
}

/** Запрос эмбеддингов прерван по AbortSignal (таймаут вызывающего); use case трактует как тайм-аут. */
export class EmbeddingAbortedError extends Error {
    constructor() {
        super('Запрос эмбеддингов прерван (AbortSignal)');
        this.name = 'EmbeddingAbortedError';
    }
}

/** Сбой реранкинга: HTTP-ошибка, невалидный ответ, сеть или AbortSignal. */
export class RerankError extends Error {
    constructor(
        message: string,
        readonly status: number | null,
        readonly aborted: boolean,
    ) {
        super(message);
        this.name = 'RerankError';
    }
}

/** Запрошенный раздел деталей не существует для этой сущности; текст предназначен модели агента. */
export class InvalidDetailsSectionError extends Error {
    constructor(
        readonly entity: 'program' | 'course',
        readonly invalid: readonly string[],
        readonly allowed: readonly string[],
    ) {
        super(
            `Раздел ${invalid.join(', ')} недопустим для ${entity === 'program' ? 'программы' : 'курса'}. Допустимые разделы: ${allowed.join(', ')}`,
        );
        this.name = 'InvalidDetailsSectionError';
    }
}

/** Режим «все разделы» запрошен для нескольких записей; текст предназначен модели агента. */
export class DetailsAllMultipleIdsError extends Error {
    constructor(readonly idsCount: number) {
        super(
            `fields="all" (все разделы) допустимы только для одной записи, передано id: ${String(idsCount)}. Запросите записи по одной или перечислите нужные разделы списком.`,
        );
        this.name = 'DetailsAllMultipleIdsError';
    }
}

/** Идентификатор относится к другой сущности, чем заданная в запросе деталей. */
export class CatalogIdEntityMismatchError extends Error {
    constructor(
        readonly sourceId: string,
        readonly entity: 'program' | 'course',
    ) {
        super(
            `Идентификатор ${sourceId} не подходит для entity=${entity}: ${entity === 'program' ? 'ПРГ-NNNN' : 'КРС-NNNN'}`,
        );
        this.name = 'CatalogIdEntityMismatchError';
    }
}

/** Код справочника из снимка каталога не найден в справочнике целевой БД. */
export class CatalogSnapshotDictionaryMismatchError extends Error {
    constructor(
        readonly dictionary: string,
        readonly code: string,
    ) {
        super(`Справочник ${dictionary}: кода «${code}» из снимка нет в БД`);
        this.name = 'CatalogSnapshotDictionaryMismatchError';
    }
}

export const CatalogErrorCode = {
    IdInvalid: 'CATALOG_ID_INVALID',
    RecordNotFound: 'CATALOG_RECORD_NOT_FOUND',
} as const;

/** Идентификатор записи каталога не соответствует ПРГ-NNNN / КРС-NNNN. */
export class CatalogIdInvalidError extends BaseError {
    readonly code = CatalogErrorCode.IdInvalid;

    constructor(readonly raw: string) {
        super(`Неверный идентификатор записи каталога: ${JSON.stringify(raw)}`);
    }
}

/** Записи с таким идентификатором нет в каталоге. */
export class CatalogRecordNotFoundError extends BaseError {
    readonly code = CatalogErrorCode.RecordNotFound;

    constructor(readonly sourceId: string) {
        super(`Запись каталога ${sourceId} не найдена`);
    }
}
