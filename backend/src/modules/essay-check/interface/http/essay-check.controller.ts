import {
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Param,
    Post,
    Req,
    Res,
    StreamableFile,
} from '@nestjs/common';
import {
    ApiBody,
    ApiConsumes,
    ApiOperation,
    ApiParam,
    ApiProduces,
    ApiResponse,
    ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { apiErrorResponse } from '../../../../shared/http/api-error-response.decorator';
import { attachmentDisposition } from '../../../../shared/http/content-disposition';
import { Public } from '../../../auth/interface/http/decorators';
import { GetEssayCheckUseCase } from '../../application/get-essay-check.use-case';
import { RenderEssayCheckReportUseCase } from '../../application/render-essay-check-report.use-case';
import { SubmitEssayCheckUseCase } from '../../application/submit-essay-check.use-case';
import { EssayCheckNotFoundError } from '../../domain/errors';
import type { EssayCheckSettings } from '../../essay-check.config';
import { ESSAY_CHECK_SETTINGS } from '../../essay-check.tokens';
import { toEssayCheckHttpException } from './essay-check-error-status';
import {
    EssayCheckAcceptedResponse,
    EssayCheckBody,
    EssayCheckViewResponseDto,
} from './essay-check.responses';
import {
    essayCheckIdSchema,
    essayCheckViewSchema,
    type EssayCheckViewResponse,
} from './essay-check.schemas';
import { readEssayForm } from './multipart-essay-form';

const notFound = apiErrorResponse(
    HttpStatus.NOT_FOUND,
    'ESSAY_CHECK_NOT_FOUND: no such check, it is deleted by retention or the id is not a UUID',
);

/** An id that is not a UUID is simply an unknown check (404), not a validation error. */
function parseId(raw: string): string {
    const parsed = essayCheckIdSchema.safeParse(raw);
    if (!parsed.success) throw new EssayCheckNotFoundError();
    return parsed.data;
}

// Public endpoints for the synergy.ru site: no token, the id is the capability, abuse is
// limited per IP in the use case.
@ApiTags('essay-check')
@Public()
@Controller('essay-checks')
export class EssayCheckController {
    constructor(
        private readonly submitEssayCheck: SubmitEssayCheckUseCase,
        private readonly getEssayCheck: GetEssayCheckUseCase,
        private readonly renderReport: RenderEssayCheckReportUseCase,
        @Inject(ESSAY_CHECK_SETTINGS)
        private readonly settings: Pick<EssayCheckSettings, 'maxFileBytes'>,
    ) {}

    @Post()
    @HttpCode(HttpStatus.ACCEPTED)
    @ApiOperation({
        summary: 'Submit an essay for checking (multipart: topic, text or file)',
        description:
            'Exactly one of text or file (docx or pdf). The check runs in the background: poll GET /essay-checks/:id.',
    })
    @ApiConsumes('multipart/form-data')
    @ApiBody({ type: EssayCheckBody })
    @ApiResponse({
        status: HttpStatus.ACCEPTED,
        description: 'The check is queued',
        type: EssayCheckAcceptedResponse,
    })
    @apiErrorResponse(
        HttpStatus.BAD_REQUEST,
        'ESSAY_CHECK_INVALID_INPUT: no topic, text and file together or none, no words, second file or unknown field; ESSAY_TEXT_TOO_LONG: over 2000 words or 30000 characters',
    )
    @apiErrorResponse(
        HttpStatus.PAYLOAD_TOO_LARGE,
        'ESSAY_FILE_TOO_LARGE: over the max file size of ESSAY_CHECK_CONFIG (the rest of the body is not read)',
    )
    @apiErrorResponse(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'ESSAY_FILE_UNSUPPORTED: not a docx or pdf by content',
    )
    @apiErrorResponse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'ESSAY_FILE_UNREADABLE: broken, password-protected or a scan; paste the text instead',
    )
    @apiErrorResponse(
        HttpStatus.TOO_MANY_REQUESTS,
        'ESSAY_CHECK_RATE_LIMITED: the wait in seconds is in the Retry-After header',
    )
    async submit(@Req() request: Request): Promise<EssayCheckAcceptedResponse> {
        try {
            const form = await readEssayForm(request, {
                maxFileBytes: this.settings.maxFileBytes,
            });
            return await this.submitEssayCheck.execute({
                topic: form.topic ?? '',
                ...(form.text !== undefined ? { text: form.text } : {}),
                ...(form.file ? { file: form.file } : {}),
                // request.ip honors TRUST_PROXY (set in configureHttp)
                clientIp: request.ip ?? 'unknown',
            });
        } catch (error) {
            // The rest of the body (after 413, 400) is read and dropped: otherwise the client
            // gets no answer or the keep-alive socket hangs.
            if (!request.complete) {
                request.unpipe();
                request.resume();
            }
            throw toEssayCheckHttpException(error) ?? error;
        }
    }

    @Get(':id')
    @ApiOperation({ summary: 'Status and result of a check' })
    @ApiParam({ name: 'id', format: 'uuid' })
    @ApiResponse({
        status: HttpStatus.OK,
        description: 'queued, processing, done (result, reportUrl) or failed (error)',
        type: EssayCheckViewResponseDto,
    })
    @notFound
    async get(@Param('id') id: string): Promise<EssayCheckViewResponse> {
        try {
            return essayCheckViewSchema.parse(
                await this.getEssayCheck.execute({ id: parseId(id) }),
            );
        } catch (error) {
            throw toEssayCheckHttpException(error) ?? error;
        }
    }

    @Get(':id/report.pdf')
    @ApiOperation({ summary: 'PDF report of a finished check, generated on the fly' })
    @ApiParam({ name: 'id', format: 'uuid' })
    @ApiProduces('application/pdf')
    @ApiResponse({ status: HttpStatus.OK, description: 'PDF as an attachment' })
    @apiErrorResponse(HttpStatus.CONFLICT, 'ESSAY_CHECK_NOT_READY: the check is not done')
    @notFound
    async report(
        @Param('id') id: string,
        @Res({ passthrough: true }) response: Response,
    ): Promise<StreamableFile> {
        try {
            const report = await this.renderReport.execute({ id: parseId(id) });
            response.setHeader('X-Content-Type-Options', 'nosniff');
            return new StreamableFile(report.buffer, {
                type: 'application/pdf',
                disposition: attachmentDisposition(report.fileName),
                length: report.buffer.length,
            });
        } catch (error) {
            throw toEssayCheckHttpException(error) ?? error;
        }
    }
}
