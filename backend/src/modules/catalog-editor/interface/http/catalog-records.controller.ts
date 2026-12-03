import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Patch,
    Post,
    Query,
    UseFilters,
} from '@nestjs/common';
import {
    ApiBearerAuth,
    ApiBody,
    ApiOperation,
    ApiParam,
    ApiResponse,
    ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { zodToOpenApi } from '../../../../shared/http/zod-openapi';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { CurrentUser, type AuthenticatedUser } from '../../../auth/interface/http/decorators';
import { CreateCatalogRecordUseCase } from '../../application/use-cases/create-catalog-record.use-case';
import { DeleteCatalogRecordUseCase } from '../../application/use-cases/delete-catalog-record.use-case';
import { EditCatalogRecordUseCase } from '../../application/use-cases/edit-catalog-record.use-case';
import { GetCatalogRecordUseCase } from '../../application/use-cases/get-catalog-record.use-case';
import { ListCatalogRecordsUseCase } from '../../application/use-cases/list-catalog-records.use-case';
import type { CatalogEditCommand } from '../../domain/catalog-edit';
import { CatalogEditorExceptionFilter } from './catalog-editor-exception.filter';
import {
    CatalogRecordPageResponse,
    CatalogRecordResponse,
    toCatalogRecordPageResponse,
    toCatalogRecordResponse,
} from './catalog-records.responses';
import {
    addExamBodySchema,
    addPriceBodySchema,
    createRecordBodySchema,
    listRecordsQuerySchema,
    offerBodySchema,
    patchExamBodySchema,
    patchPriceBodySchema,
    patchRecordBodySchema,
    versionQuerySchema,
    type AddExamBody,
    type AddPriceBody,
    type CreateRecordBody,
    type ListRecordsQuery,
    type OfferBody,
    type PatchExamBody,
    type PatchPriceBody,
    type PatchRecordBody,
    type VersionQuery,
} from './catalog-records.schemas';
import { editorOf } from './editor-of';
import { SourceIdPipe } from './source-id.pipe';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

const unauthorized = errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token');
const forbidden = errorResponse(
    HttpStatus.FORBIDDEN,
    'CATALOG_EDIT_FORBIDDEN: нет права catalog.edit',
);
const badRequest = errorResponse(
    HttpStatus.BAD_REQUEST,
    'Неверное тело/параметры; CATALOG_ID_INVALID; CATALOG_EDIT_VALIDATION с fieldErrors',
);
const notFound = errorResponse(
    HttpStatus.NOT_FOUND,
    'CATALOG_RECORD_NOT_FOUND / CATALOG_OFFER_NOT_FOUND / CATALOG_PRICE_NOT_FOUND / CATALOG_EXAM_NOT_FOUND',
);
const conflict = errorResponse(
    HttpStatus.CONFLICT,
    'CATALOG_EDIT_CONFLICT (в теле current - актуальная запись) / CATALOG_EDIT_DUPLICATE',
);

const sourceIdParam = ApiParam({
    name: 'sourceId',
    example: 'ПРГ-0001',
    description: 'ПРГ-NNNN или КРС-NNNN',
});

const sourceIdPipe = new SourceIdPipe();
const pipe = <T extends Parameters<typeof zodToOpenApi>[0]>(schema: T): ZodValidationPipe<T> =>
    new ZodValidationPipe(schema);

function fieldsOf(body: Record<string, unknown>): Record<string, unknown> {
    const { version: _version, info: _info, kind: _kind, ...fields } = body;
    return fields;
}

/** Записи каталога: список, карточка, правка, варианты, цены, испытания (D9). */
@ApiTags('catalog-editor')
@ApiBearerAuth()
@Controller('catalog/editor/records')
@UseFilters(CatalogEditorExceptionFilter)
export class CatalogRecordsController {
    constructor(
        private readonly list: ListCatalogRecordsUseCase,
        private readonly get: GetCatalogRecordUseCase,
        private readonly create: CreateCatalogRecordUseCase,
        private readonly edit: EditCatalogRecordUseCase,
        private readonly remove: DeleteCatalogRecordUseCase,
    ) {}

    @Get()
    @ApiOperation({
        summary: 'Страница записей: фильтры, сортировка, агрегаты по ценам (catalog.edit)',
    })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordPageResponse })
    @badRequest
    @unauthorized
    @forbidden
    async listRecords(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Query(pipe(listRecordsQuerySchema)) query: ListRecordsQuery,
    ): Promise<CatalogRecordPageResponse> {
        return toCatalogRecordPageResponse(
            await this.list.execute({ editor: editorOf(user), query }),
        );
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Создать программу или курс; source_id присваивается автоматически' })
    @ApiBody({ schema: zodToOpenApi(createRecordBodySchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    async createRecord(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Body(pipe(createRecordBodySchema)) body: CreateRecordBody,
    ): Promise<CatalogRecordResponse> {
        return toCatalogRecordResponse(
            await this.create.execute({
                editor: editorOf(user),
                kind: body.kind,
                fields: fieldsOf(body),
                ...(body.info === undefined ? {} : { info: body.info }),
            }),
        );
    }

    @Get(':sourceId')
    @sourceIdParam
    @ApiOperation({
        summary: 'Запись целиком: поля, варианты с ценами, описание, испытания, версия',
    })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    async getRecord(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
    ): Promise<CatalogRecordResponse> {
        return toCatalogRecordResponse(
            await this.get.execute({ editor: editorOf(user), sourceId }),
        );
    }

    @Patch(':sourceId')
    @sourceIdParam
    @ApiOperation({
        summary: 'Изменить поля и описание записи; сохраняются только переданные поля',
    })
    @ApiBody({ schema: zodToOpenApi(patchRecordBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchRecord(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Body(pipe(patchRecordBodySchema)) body: PatchRecordBody,
    ): Promise<CatalogRecordResponse> {
        return this.apply(user, sourceId, {
            type: 'update-record',
            expectedVersion: body.version,
            fields: fieldsOf(body),
            info: body.info,
        });
    }

    @Delete(':sourceId')
    @HttpCode(HttpStatus.NO_CONTENT)
    @sourceIdParam
    @ApiOperation({
        summary: 'Удалить запись со всем содержимым; ?version= - версия из последнего ответа',
    })
    @ApiResponse({ status: HttpStatus.NO_CONTENT })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteRecord(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<void> {
        await this.remove.execute({
            editor: editorOf(user),
            sourceId,
            expectedVersion: query.version,
        });
    }

    @Post(':sourceId/offers')
    @HttpCode(HttpStatus.OK)
    @sourceIdParam
    @ApiOperation({ summary: 'Добавить вариант обучения' })
    @ApiBody({ schema: zodToOpenApi(offerBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async addOffer(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Body(pipe(offerBodySchema)) body: OfferBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...offer } = body;
        return this.apply(user, sourceId, { type: 'add-offer', expectedVersion: version, offer });
    }

    @Patch(':sourceId/offers/:offerId')
    @sourceIdParam
    @ApiOperation({ summary: 'Изменить вариант обучения' })
    @ApiBody({ schema: zodToOpenApi(offerBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchOffer(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('offerId') offerId: string,
        @Body(pipe(offerBodySchema)) body: OfferBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...patch } = body;
        return this.apply(user, sourceId, {
            type: 'update-offer',
            expectedVersion: version,
            offerId,
            patch,
        });
    }

    @Delete(':sourceId/offers/:offerId')
    @sourceIdParam
    @ApiOperation({ summary: 'Удалить вариант вместе с ценами; ?version=' })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteOffer(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('offerId') offerId: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<CatalogRecordResponse> {
        return this.apply(user, sourceId, {
            type: 'remove-offer',
            expectedVersion: query.version,
            offerId,
        });
    }

    @Post(':sourceId/offers/:offerId/prices')
    @HttpCode(HttpStatus.OK)
    @sourceIdParam
    @ApiOperation({ summary: 'Добавить цену к варианту; сумма в рублях' })
    @ApiBody({ schema: zodToOpenApi(addPriceBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async addPrice(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('offerId') offerId: string,
        @Body(pipe(addPriceBodySchema)) body: AddPriceBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...price } = body;
        return this.apply(user, sourceId, {
            type: 'add-price',
            expectedVersion: version,
            offerId,
            price,
        });
    }

    @Patch(':sourceId/offers/:offerId/prices/:priceId')
    @sourceIdParam
    @ApiOperation({ summary: 'Изменить цену' })
    @ApiBody({ schema: zodToOpenApi(patchPriceBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchPrice(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('offerId') offerId: string,
        @Param('priceId') priceId: string,
        @Body(pipe(patchPriceBodySchema)) body: PatchPriceBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...patch } = body;
        return this.apply(user, sourceId, {
            type: 'update-price',
            expectedVersion: version,
            offerId,
            priceId,
            patch,
        });
    }

    @Delete(':sourceId/offers/:offerId/prices/:priceId')
    @sourceIdParam
    @ApiOperation({ summary: 'Удалить цену; ?version=' })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deletePrice(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('offerId') offerId: string,
        @Param('priceId') priceId: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<CatalogRecordResponse> {
        return this.apply(user, sourceId, {
            type: 'remove-price',
            expectedVersion: query.version,
            offerId,
            priceId,
        });
    }

    @Post(':sourceId/exams')
    @HttpCode(HttpStatus.OK)
    @sourceIdParam
    @ApiOperation({ summary: 'Добавить вступительное испытание (только программа)' })
    @ApiBody({ schema: zodToOpenApi(addExamBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async addExam(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Body(pipe(addExamBodySchema)) body: AddExamBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...exam } = body;
        return this.apply(user, sourceId, { type: 'add-exam', expectedVersion: version, exam });
    }

    @Patch(':sourceId/exams/:examId')
    @sourceIdParam
    @ApiOperation({ summary: 'Изменить вступительное испытание' })
    @ApiBody({ schema: zodToOpenApi(patchExamBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async patchExam(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('examId') examId: string,
        @Body(pipe(patchExamBodySchema)) body: PatchExamBody,
    ): Promise<CatalogRecordResponse> {
        const { version, ...patch } = body;
        return this.apply(user, sourceId, {
            type: 'update-exam',
            expectedVersion: version,
            examId,
            patch,
        });
    }

    @Delete(':sourceId/exams/:examId')
    @sourceIdParam
    @ApiOperation({ summary: 'Удалить вступительное испытание; ?version=' })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogRecordResponse })
    @badRequest
    @unauthorized
    @forbidden
    @notFound
    @conflict
    async deleteExam(
        @CurrentUser() user: AuthenticatedUser | undefined,
        @Param('sourceId', sourceIdPipe) sourceId: string,
        @Param('examId') examId: string,
        @Query(pipe(versionQuerySchema)) query: VersionQuery,
    ): Promise<CatalogRecordResponse> {
        return this.apply(user, sourceId, {
            type: 'remove-exam',
            expectedVersion: query.version,
            examId,
        });
    }

    private async apply(
        user: AuthenticatedUser | undefined,
        sourceId: string,
        command: CatalogEditCommand,
    ): Promise<CatalogRecordResponse> {
        return toCatalogRecordResponse(
            await this.edit.execute({ editor: editorOf(user), sourceId, command }),
        );
    }
}
