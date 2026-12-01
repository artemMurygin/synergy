import { HttpStatus } from '@nestjs/common';
import { registerErrorStatuses } from '../../../shared/http/error-status.registry';
import { CatalogErrorCode } from '../domain/errors';

export function registerCatalogErrorStatuses(): void {
    registerErrorStatuses({
        [CatalogErrorCode.IdInvalid]: HttpStatus.BAD_REQUEST,
        [CatalogErrorCode.RecordNotFound]: HttpStatus.NOT_FOUND,
    });
}
