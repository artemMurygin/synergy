import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { zodToOpenApi } from '../../../../shared/http/zod-openapi';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { Roles } from '../../../auth/interface/http/decorators';
import { SendTestQualityReportUseCase } from '../../application/quality-report/send-test-quality-report.use-case';
import { TestQualityReportResponse } from './quality-report-admin.responses';
import {
    sendTestQualityReportBodySchema,
    sendTestQualityReportSchema,
    type SendTestQualityReportBody,
} from './quality-report-admin.schemas';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

@ApiTags('admin-vocal-ai')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/vocal-ai/quality-report')
export class QualityReportAdminController {
    constructor(private readonly sendTestReport: SendTestQualityReportUseCase) {}

    @Post('send-test')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Build the daily quality report now and send it to a Telegram chat (default qualityReport.chatId, the daily report group). Does not touch stored reports, can be repeated (admin)',
    })
    @ApiBody({ schema: zodToOpenApi(sendTestQualityReportBodySchema), required: false })
    @ApiResponse({ status: HttpStatus.OK, type: TestQualityReportResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid date or chatId')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async sendTest(
        @Body(new ZodValidationPipe(sendTestQualityReportSchema)) body: SendTestQualityReportBody,
    ): Promise<TestQualityReportResponse> {
        const result = await this.sendTestReport.execute({
            reportDate: body.date,
            chatId: body.chatId,
            isDryRun: body.dryRun,
        });
        return new TestQualityReportResponse(result);
    }
}
