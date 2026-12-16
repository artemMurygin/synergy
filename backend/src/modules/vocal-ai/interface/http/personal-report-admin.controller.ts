import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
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
import { formationMoment } from '../../application/quality-report/calculate-quality-report';
import { DeletePersonalReportsUseCase } from '../../application/personal-report/delete-personal-reports.use-case';
import { ListPersonalReportRecipientsUseCase } from '../../application/personal-report/list-personal-report-recipients.use-case';
import { RunPersonalReportsUseCase } from '../../application/personal-report/run-personal-reports.use-case';
import { SendTestPersonalReportUseCase } from '../../application/personal-report/send-test-personal-report.use-case';
import { ClockPort } from '../../domain/ports/clock.port';
import {
    DeletePersonalReportsResponse,
    PersonalReportRecipientResponse,
    RunPersonalReportResponse,
    TestPersonalReportResponse,
} from './personal-report-admin.responses';
import {
    deletePersonalReportsQuerySchema,
    type DeletePersonalReportsQuery,
    runPersonalReportsSchema,
    type RunPersonalReportsBody,
    sendTestPersonalReportBodySchema,
    sendTestPersonalReportSchema,
    type SendTestPersonalReportBody,
} from './personal-report-admin.schemas';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

@ApiTags('admin-vocal-ai')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/vocal-ai/personal-report')
export class PersonalReportAdminController {
    constructor(
        private readonly sendTestReport: SendTestPersonalReportUseCase,
        private readonly runReports: RunPersonalReportsUseCase,
        private readonly deleteReports: DeletePersonalReportsUseCase,
        private readonly listRecipients: ListPersonalReportRecipientsUseCase,
        private readonly clock: ClockPort,
    ) {}

    @Get('recipients')
    @ApiOperation({
        summary:
            'Departments of the personal report whitelist: head, delivery readiness, linked and unlinked employees. No LLM, nothing is sent (admin)',
    })
    @ApiResponse({ status: HttpStatus.OK, type: [PersonalReportRecipientResponse] })
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async recipients(): Promise<PersonalReportRecipientResponse[]> {
        const rows = await this.listRecipients.execute();
        return rows.map((row) => new PersonalReportRecipientResponse(row));
    }

    @Post('send-test')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Build the personal report of one department now and send it to a Telegram chat (default personalReportTestChatId, never the head unless chatId is given). Stores nothing, can be repeated (admin)',
    })
    @ApiBody({ schema: zodToOpenApi(sendTestPersonalReportBodySchema) })
    @ApiResponse({ status: HttpStatus.OK, type: TestPersonalReportResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid date, at or chatId')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    @errorResponse(HttpStatus.NOT_FOUND, 'Department not found')
    async sendTest(
        @Body(new ZodValidationPipe(sendTestPersonalReportSchema)) body: SendTestPersonalReportBody,
    ): Promise<TestPersonalReportResponse> {
        const result = await this.sendTestReport.execute({
            departmentId: body.departmentId,
            formedAt: formationMoment({ reportDate: body.date, at: body.at }, this.clock.now()),
            ...(body.chatId === undefined ? {} : { chatId: body.chatId }),
            dryRun: body.dryRun,
            llm: body.llm,
            debug: body.debug,
        });
        return new TestPersonalReportResponse(result);
    }

    @Post('run')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Run personal reports for a date manually: send=false stores them as skipped/manual_no_send (baseline for the next day), send=true behaves like the 09:00 run. An already stored report is not changed (admin)',
    })
    @ApiBody({ schema: zodToOpenApi(runPersonalReportsSchema) })
    @ApiResponse({ status: HttpStatus.OK, type: [RunPersonalReportResponse] })
    @errorResponse(
        HttpStatus.BAD_REQUEST,
        'Invalid date, missing send or department outside the whitelist',
    )
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async run(
        @Body(new ZodValidationPipe(runPersonalReportsSchema)) body: RunPersonalReportsBody,
    ): Promise<RunPersonalReportResponse[]> {
        const results = await this.runReports.execute({
            formedAt: formationMoment({ reportDate: body.date, at: body.at }, this.clock.now()),
            send: body.send,
            ...(body.departmentIds === undefined ? {} : { departmentIds: body.departmentIds }),
        });
        return results.map((result) => new RunPersonalReportResponse(result));
    }

    @Delete('reports')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Delete stored personal reports with employee snapshots for report dates [from, to] inclusive; deleted dates stop being a comparison baseline and can be run again (admin)',
    })
    @ApiQuery({ name: 'from', example: '2026-12-08' })
    @ApiQuery({ name: 'to', example: '2026-12-09' })
    @ApiQuery({ name: 'departmentId', required: false })
    @ApiResponse({ status: HttpStatus.OK, type: DeletePersonalReportsResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid dates or from later than to')
    @errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    async deleteStored(
        @Query(new ZodValidationPipe(deletePersonalReportsQuerySchema))
        query: DeletePersonalReportsQuery,
    ): Promise<DeletePersonalReportsResponse> {
        const result = await this.deleteReports.execute({
            from: query.from,
            to: query.to,
            ...(query.departmentId === undefined ? {} : { departmentId: query.departmentId }),
        });
        return new DeletePersonalReportsResponse(result);
    }
}
