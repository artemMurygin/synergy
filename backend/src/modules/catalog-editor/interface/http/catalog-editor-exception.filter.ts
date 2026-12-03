import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { RequestContext } from '../../../../shared/context/request-context';
import {
    CatalogEditConflictError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
} from '../../domain/errors';
import type { CatalogRecord } from '../../domain/catalog-record';
import { toCatalogRecordResponse } from './catalog-records.responses';

function isRecord(entity: unknown): entity is CatalogRecord {
    return (
        typeof entity === 'object' && entity !== null && 'offers' in entity && 'sourceId' in entity
    );
}

/**
 * Ошибки с полезной нагрузкой для редактора: `fieldErrors` (400), актуальная запись `current` и
 * версия (409 конфликт), `usageCount` (409 «используется»). Остальное - общий фильтр.
 */
@Catch(CatalogEditValidationError, CatalogEditConflictError, CatalogEntityInUseError)
export class CatalogEditorExceptionFilter implements ExceptionFilter {
    constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

    catch(
        error: CatalogEditValidationError | CatalogEditConflictError | CatalogEntityInUseError,
        host: ArgumentsHost,
    ): void {
        const status =
            error instanceof CatalogEditValidationError
                ? HttpStatus.BAD_REQUEST
                : HttpStatus.CONFLICT;
        const extras: Record<string, unknown> =
            error instanceof CatalogEditValidationError
                ? { fieldErrors: error.fieldErrors }
                : error instanceof CatalogEntityInUseError
                  ? { entity: error.entity, usageCount: error.usageCount }
                  : {
                        expectedVersion: error.expectedVersion,
                        ...(error.actualVersion === undefined
                            ? {}
                            : { actualVersion: error.actualVersion }),
                        ...(isRecord(error.entity)
                            ? { current: toCatalogRecordResponse(error.entity) }
                            : {}),
                    };
        const { httpAdapter } = this.httpAdapterHost;
        httpAdapter.reply(
            host.switchToHttp().getResponse<unknown>(),
            {
                statusCode: status,
                message: error.message,
                error: error.code,
                code: error.code,
                ...extras,
                correlationId: RequestContext.getCorrelationId(),
                requestId: RequestContext.getRequestId(),
            },
            status,
        );
    }
}
