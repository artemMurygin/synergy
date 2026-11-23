import {
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { ListOpenPasswordResetRequestsUseCase } from '../../application/list-open-password-reset-requests.use-case';
import { RejectPasswordResetRequestUseCase } from '../../application/reject-password-reset-request.use-case';
import {
    type ListPasswordResetRequestsQuery,
    listPasswordResetRequestsQuerySchema,
    type PasswordResetRequestResponse,
    toPasswordResetRequestResponse,
} from './admin.schemas';
import { type AuthenticatedUser, CurrentUser, Roles } from './decorators';

@ApiTags('admin-password-reset-requests')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/password-reset-requests')
export class AdminPasswordResetRequestsController {
    constructor(
        private readonly listOpen: ListOpenPasswordResetRequestsUseCase,
        private readonly rejectRequest: RejectPasswordResetRequestUseCase,
    ) {}

    @Get()
    @ApiOperation({
        summary: 'Open password reset requests, oldest first; optional employee filter',
    })
    async list(
        @Query(new ZodValidationPipe(listPasswordResetRequestsQuerySchema))
        query: ListPasswordResetRequestsQuery,
    ): Promise<{
        items: PasswordResetRequestResponse[];
        total: number;
        limit: number;
        page: number;
    }> {
        const result = await this.listOpen.execute({
            limit: query.limit,
            page: query.page,
            ...(query.employeeId === undefined ? {} : { employeeId: query.employeeId }),
        });
        return {
            items: result.items.map((item) => toPasswordResetRequestResponse(item)),
            total: result.total,
            limit: result.limit,
            page: result.page,
        };
    }

    @Post(':id/reject')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Reject an open request: the password and sessions stay as they are' })
    async reject(
        @Param('id', ParseUUIDPipe) id: string,
        @CurrentUser() user: AuthenticatedUser,
    ): Promise<PasswordResetRequestResponse> {
        const view = await this.rejectRequest.execute({ actorId: user.id, requestId: id });
        return toPasswordResetRequestResponse(view, { withStatus: true });
    }
}
