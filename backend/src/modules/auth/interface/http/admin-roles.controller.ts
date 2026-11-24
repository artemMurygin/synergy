import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { CreateRoleUseCase } from '../../application/create-role.use-case';
import { DeleteRoleUseCase } from '../../application/delete-role.use-case';
import { GetRoleUseCase } from '../../application/get-role.use-case';
import { ListPermissionsUseCase } from '../../application/list-permissions.use-case';
import { ListRolesUseCase } from '../../application/list-roles.use-case';
import { UpdateRoleUseCase } from '../../application/update-role.use-case';
import type { PermissionCatalogEntry } from '../../domain/access/permission-catalog';
import {
    type CreateRoleBody,
    createRoleBodySchema,
    type RoleResponse,
    toRoleResponse,
    type UpdateRoleBody,
    updateRoleBodySchema,
} from './admin.schemas';
import { type AuthenticatedUser, CurrentUser, Roles } from './decorators';

/** Role directory and the permission catalog; the system `admin` role only. */
@ApiTags('admin-roles')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin')
export class AdminRolesController {
    constructor(
        private readonly listRoles: ListRolesUseCase,
        private readonly getRole: GetRoleUseCase,
        private readonly createRole: CreateRoleUseCase,
        private readonly updateRole: UpdateRoleUseCase,
        private readonly deleteRole: DeleteRoleUseCase,
        private readonly listPermissions: ListPermissionsUseCase,
    ) {}

    @Get('roles')
    @ApiOperation({ summary: 'Roles by name with grants and the number of employees' })
    async list(): Promise<RoleResponse[]> {
        return (await this.listRoles.execute()).map(toRoleResponse);
    }

    @Post('roles')
    @ApiOperation({ summary: 'Create a custom role' })
    @ApiResponse({ status: HttpStatus.CONFLICT, description: 'ROLE_NAME_TAKEN' })
    @ApiResponse({
        status: HttpStatus.BAD_REQUEST,
        description: 'PERMISSION_UNKNOWN | PERMISSION_SCOPE_INVALID',
    })
    async create(
        @CurrentUser() actor: AuthenticatedUser,
        @Body(new ZodValidationPipe(createRoleBodySchema)) body: CreateRoleBody,
    ): Promise<RoleResponse> {
        return toRoleResponse(await this.createRole.execute(actor.id, body));
    }

    @Get('roles/:id')
    @ApiOperation({ summary: 'Role card' })
    @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'ROLE_NOT_FOUND' })
    async get(@Param('id', ParseUUIDPipe) id: string): Promise<RoleResponse> {
        return toRoleResponse(await this.getRole.execute(id));
    }

    @Patch('roles/:id')
    @ApiOperation({ summary: 'Edit a role; the grants, when given, replace the whole set' })
    @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'ROLE_NOT_FOUND' })
    @ApiResponse({
        status: HttpStatus.CONFLICT,
        description: 'ROLE_NAME_TAKEN | ROLE_SYSTEM_PROTECTED',
    })
    async update(
        @CurrentUser() actor: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(updateRoleBodySchema)) body: UpdateRoleBody,
    ): Promise<RoleResponse> {
        return toRoleResponse(await this.updateRole.execute(actor.id, id, body));
    }

    @Delete('roles/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Delete a free custom role' })
    @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'ROLE_NOT_FOUND' })
    @ApiResponse({
        status: HttpStatus.CONFLICT,
        description: 'ROLE_IN_USE (with assignmentCount) | ROLE_SYSTEM_PROTECTED',
    })
    async remove(
        @CurrentUser() actor: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<void> {
        await this.deleteRole.execute(actor.id, id);
    }

    @Get('permissions')
    @ApiOperation({ summary: 'Permission catalog: description and allowed scopes' })
    permissions(): PermissionCatalogEntry[] {
        return [...this.listPermissions.execute()];
    }
}
