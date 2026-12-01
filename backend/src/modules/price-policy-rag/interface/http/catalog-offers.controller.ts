import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { GetCatalogOffersUseCase } from '../../application/use-cases/get-catalog-offers.use-case';
import { CatalogOffersResponse } from './catalog-offers.responses';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

@ApiTags('catalog')
@ApiBearerAuth()
@Controller('catalog')
export class CatalogOffersController {
    constructor(private readonly getOffers: GetCatalogOffersUseCase) {}

    @Get('records/:sourceId/offers')
    @ApiOperation({
        summary:
            'Цены и документы записи каталога (программа или курс); любой вошедший пользователь',
    })
    @ApiParam({ name: 'sourceId', example: 'ПРГ-0160', description: 'ПРГ-NNNN или КРС-NNNN' })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogOffersResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'CATALOG_ID_INVALID: неверный идентификатор')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.NOT_FOUND, 'CATALOG_RECORD_NOT_FOUND: записи нет')
    async offers(@Param('sourceId') sourceId: string): Promise<CatalogOffersResponse> {
        return new CatalogOffersResponse(await this.getOffers.execute(sourceId));
    }
}
