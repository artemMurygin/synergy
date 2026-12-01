import { Controller, Get, HttpStatus, Param, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { Public } from '../../../auth/interface/http/decorators';
import { OpenBlockShotUseCase } from '../../application/open-block-shot.use-case';

/** Выдача снимка блока по подписанному токену: вход не нужен, доступ даёт сам токен. */
@ApiTags('site-monitor')
@Public()
@Controller('site-monitor/shots')
export class SiteMonitorShotsController {
    constructor(private readonly openShot: OpenBlockShotUseCase) {}

    @Get(':token')
    @ApiOperation({ summary: 'PNG снимка блока по подписанной ссылке (1 час)' })
    @ApiProduces('image/png')
    @ApiResponse({ status: HttpStatus.OK, description: 'PNG' })
    @ApiResponse({
        status: HttpStatus.NOT_FOUND,
        description: 'SITE_MONITOR_SHOT_NOT_FOUND',
        type: ApiErrorResponse,
    })
    async shot(
        @Param('token') token: string,
        @Res({ passthrough: true }) response: Response,
    ): Promise<StreamableFile> {
        const { stream } = await this.openShot.execute({ token });
        response.setHeader('Cache-Control', 'private, max-age=3600');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        return new StreamableFile(stream, { type: 'image/png' });
    }
}
