import { Body, Controller, Delete, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import {
    ApiBearerAuth,
    ApiBody,
    ApiOperation,
    ApiQuery,
    ApiResponse,
    ApiTags,
} from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { zodToOpenApi } from '../../../../shared/http/zod-openapi';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { Roles } from '../../../auth/interface/http/decorators';
import { DeleteQualityReportsUseCase } from '../../application/quality-report/delete-quality-reports.use-case';
import { RunQualityReportUseCase } from '../../application/quality-report/run-quality-report.use-case';
import { SendTestQualityReportUseCase } from '../../application/quality-report/send-test-quality-report.use-case';
import {
    DeleteQualityReportsResponse,
    RunQualityReportResponse,
    TestQualityReportResponse,
} from './quality-report-admin.responses';
import {
    deleteQualityReportsQuerySchema,
    type DeleteQualityReportsQuery,
    runQualityReportSchema,
    type RunQualityReportBody,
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
    constructor(
        private readonly sendTestReport: SendTestQualityReportUseCase,
        private readonly runReport: RunQualityReportUseCase,
        private readonly deleteReports: DeleteQualityReportsUseCase,
    ) {}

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
            at: body.at,
            chatId: body.chatId,
            isDryRun: body.dryRun,
        });
        return new TestQualityReportResponse(result);
    }

    @Post('run')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Run the daily quality report for a date manually: send=false stores the result without sending (baseline for the next day), send=true behaves like the 09:00 run (one message per date) (admin)',
    })
    @ApiBody({ schema: zodToOpenApi(runQualityReportSchema) })
    @ApiResponse({ status: HttpStatus.OK, type: RunQualityReportResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid date or missing send')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async run(
        @Body(new ZodValidationPipe(runQualityReportSchema)) body: RunQualityReportBody,
    ): Promise<RunQualityReportResponse> {
        const result = await this.runReport.execute({
            reportDate: body.date,
            at: body.at,
            send: body.send,
        });
        return new RunQualityReportResponse(result);
    }

    @Delete('reports')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Delete stored daily quality reports for report dates [from, to] inclusive (e.g. computed by an old formula); deleted dates stop being a comparison baseline and can be run again (admin)',
    })
    @ApiQuery({ name: 'from', example: '2026-12-08' })
    @ApiQuery({ name: 'to', example: '2026-12-09' })
    @ApiResponse({ status: HttpStatus.OK, type: DeleteQualityReportsResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid dates or from later than to')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async deleteStored(
        @Query(new ZodValidationPipe(deleteQualityReportsQuerySchema))
        query: DeleteQualityReportsQuery,
    ): Promise<DeleteQualityReportsResponse> {
        const result = await this.deleteReports.execute({ fromDate: query.from, toDate: query.to });
        return new DeleteQualityReportsResponse(result);
    }
}
