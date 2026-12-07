import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { apiErrorResponse } from '../../../../shared/http/api-error-response.decorator';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { ExportUsersUseCase } from '../../application/export-users.use-case';
import { ImportUsersUseCase, type UserImportReport } from '../../application/import-users.use-case';
import type { UserTransferSnapshot } from '../../domain/user-transfer-snapshot';
import { Public } from './decorators';
import { type UserImportBody, UserImportBodyPipe } from './user-transfer.schemas';

export const dryRunQuerySchema = z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true');

@ApiTags('admin-users-transfer')
@Public()
@Controller('admin/users')
export class UserTransferController {
    constructor(
        private readonly exportUsers: ExportUsersUseCase,
        private readonly importUsers: ImportUsersUseCase,
    ) {}

    @Get('export')
    @Header('Cache-Control', 'no-store')
    @ApiOperation({
        summary: 'Download all departments and users with password hashes (no authorization)',
    })
    @ApiResponse({ status: HttpStatus.OK })
    export(): Promise<UserTransferSnapshot> {
        return this.exportUsers.execute();
    }

    @Post('import')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Load a users snapshot (only new ones); dryRun=true checks it and rolls back',
    })
    @ApiBody({
        schema: { type: 'object' },
        description: 'Export format; every user needs passwordHash',
    })
    @ApiResponse({ status: HttpStatus.OK })
    @apiErrorResponse(
        HttpStatus.BAD_REQUEST,
        'The snapshot is invalid, nothing is created (code USER_IMPORT_INVALID, problems)',
    )
    import(
        @Body(new UserImportBodyPipe()) body: UserImportBody,
        @Query('dryRun', new ZodValidationPipe(dryRunQuerySchema)) isDryRun: boolean,
    ): Promise<UserImportReport> {
        return this.importUsers.execute(body, { dryRun: isDryRun });
    }
}
