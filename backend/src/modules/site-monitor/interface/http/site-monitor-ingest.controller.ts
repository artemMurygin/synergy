import { Readable } from 'node:stream';
import { Body, Controller, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { Public } from '../../../auth/interface/http/decorators';
import {
    CreateRunUploadUseCase,
    type CreateRunUploadResult,
} from '../../application/create-run-upload.use-case';
import { PublishRunUseCase, type PublishRunResult } from '../../application/publish-run.use-case';
import { UploadBlockShotUseCase } from '../../application/upload-block-shot.use-case';
import { InvalidShotImageError, RunNotFoundError } from '../../domain/errors';
import { parseIngestReport } from './ingest.schemas';
import { SiteMonitorIngestGuard } from './site-monitor-ingest.guard';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

/** Приём отчётов монитора: статический токен вместо JWT сотрудника (см. `SiteMonitorIngestGuard`). */
@ApiTags('site-monitor-ingest')
@ApiBearerAuth()
@Public()
@UseGuards(SiteMonitorIngestGuard)
@Controller('site-monitor/ingest')
export class SiteMonitorIngestController {
    constructor(
        private readonly createUpload: CreateRunUploadUseCase,
        private readonly uploadShot: UploadBlockShotUseCase,
        private readonly publishRun: PublishRunUseCase,
    ) {}

    @Post('reports')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Загрузить модель прогона (черновик); gzip допустим, до 16 МБ' })
    @errorResponse(HttpStatus.BAD_REQUEST, 'SITE_MONITOR_INVALID_RUN')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid ingest token')
    @errorResponse(HttpStatus.PAYLOAD_TOO_LARGE, 'Body is larger than 16 MB')
    createReport(@Body() body: unknown): Promise<CreateRunUploadResult> {
        return this.createUpload.execute({ report: parseIngestReport(body) });
    }

    @Put('reports/:uploadId/shots/:cardId/:blockKey/:side')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Загрузить снимок блока: raw image/png до 5 МБ' })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Not a PNG')
    @errorResponse(
        HttpStatus.NOT_FOUND,
        'SITE_MONITOR_RUN_NOT_FOUND / SITE_MONITOR_SHOT_NOT_EXPECTED',
    )
    @errorResponse(HttpStatus.CONFLICT, 'SITE_MONITOR_RUN_NOT_UPLOADING')
    async putShot(
        @Param('uploadId') uploadId: string,
        @Param('cardId') cardId: string,
        @Param('blockKey') blockKey: string,
        @Param('side') side: string,
        @Body() body: unknown,
    ): Promise<void> {
        // Парсер raw отдаёт Buffer только для `image/png`; иначе тело пустое или JSON.
        if (!Buffer.isBuffer(body) || body.length === 0) {
            throw new InvalidShotImageError('Body must be a non-empty image/png');
        }
        await this.uploadShot.execute({
            uploadId: requireRunId(uploadId),
            cardKey: cardId,
            blockKey,
            side,
            body: Readable.from([body]),
        });
    }

    @Post('reports/:uploadId/publish')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Опубликовать прогон; повтор для опубликованного идемпотентен' })
    @errorResponse(HttpStatus.NOT_FOUND, 'SITE_MONITOR_RUN_NOT_FOUND')
    @errorResponse(HttpStatus.CONFLICT, 'SITE_MONITOR_RUN_NOT_UPLOADING')
    publish(@Param('uploadId') uploadId: string): Promise<PublishRunResult> {
        return this.publishRun.execute({ uploadId: requireRunId(uploadId) });
    }
}

/** Неуказанный в UUID-форме идентификатор — это тоже «прогон не найден», а не 400. */
function requireRunId(uploadId: string): string {
    if (!UUID.test(uploadId)) throw new RunNotFoundError(uploadId);
    return uploadId;
}
