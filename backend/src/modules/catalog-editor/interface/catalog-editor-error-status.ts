import { HttpStatus } from '@nestjs/common';
import { registerErrorStatuses } from '../../../shared/http/error-status.registry';
import { CatalogErrorCode } from '../../price-policy-rag/domain/errors';
import { CatalogEditErrorCode } from '../domain/errors';

/** Коды ошибок редактора каталога -> HTTP-статусы (контракт API, D9). */
export function registerCatalogEditorErrorStatuses(): void {
    registerErrorStatuses({
        [CatalogErrorCode.IdInvalid]: HttpStatus.BAD_REQUEST,
        [CatalogEditErrorCode.Validation]: HttpStatus.BAD_REQUEST,
        [CatalogEditErrorCode.Forbidden]: HttpStatus.FORBIDDEN,
        [CatalogEditErrorCode.RecordNotFound]: HttpStatus.NOT_FOUND,
        [CatalogEditErrorCode.OfferNotFound]: HttpStatus.NOT_FOUND,
        [CatalogEditErrorCode.PriceNotFound]: HttpStatus.NOT_FOUND,
        [CatalogEditErrorCode.ExamNotFound]: HttpStatus.NOT_FOUND,
        [CatalogEditErrorCode.EntityNotFound]: HttpStatus.NOT_FOUND,
        [CatalogEditErrorCode.Conflict]: HttpStatus.CONFLICT,
        [CatalogEditErrorCode.Duplicate]: HttpStatus.CONFLICT,
        [CatalogEditErrorCode.EntityInUse]: HttpStatus.CONFLICT,
    });
}
