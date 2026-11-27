import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../../../shared/http/api-error.response';
import { zodToOpenApi } from '../../../../shared/http/zod-openapi';
import { ZodValidationPipe } from '../../../../shared/http/zod-validation.pipe';
import { Roles } from '../../../auth/interface/http/decorators';
import { ArchiveAgentUseCase } from '../../application/archive-agent.use-case';
import { CreateAgentUseCase } from '../../application/create-agent.use-case';
import { CreateProductUseCase } from '../../application/create-product.use-case';
import { UpdateAgentUseCase } from '../../application/update-agent.use-case';
import { UpdateProductUseCase } from '../../application/update-product.use-case';
import { GetArchiveUseCase } from '../../application/get-archive.use-case';
import { GetCatalogUseCase } from '../../application/get-catalog.use-case';
import { SetProductDepartmentsUseCase } from '../../application/set-product-departments.use-case';
import {
    ArchiveResponse,
    CatalogResponse,
    ProductDepartmentsResponse,
    ProductResponse,
} from './catalog.responses';
import {
    type CreateAgentBody,
    createAgentSchema,
    type ProductNameBody,
    productNameSchema,
    type SetProductDepartmentsBody,
    setProductDepartmentsSchema,
    type UpdateAgentBody,
    updateAgentSchema,
} from './catalog.schemas';
import { AgentResponse } from './skills.responses';

const errorResponse = (status: HttpStatus, description: string): MethodDecorator =>
    ApiResponse({ status, description, type: ApiErrorResponse });

const unauthorized = errorResponse(HttpStatus.UNAUTHORIZED, 'Missing or invalid access token');
const forbidden = errorResponse(HttpStatus.FORBIDDEN, 'Requires the developer role');
const notFound = errorResponse(HttpStatus.NOT_FOUND, 'Agent not found');
const badRequest = errorResponse(HttpStatus.BAD_REQUEST, 'Invalid agent id');

@ApiTags('portal')
@ApiBearerAuth()
@Controller('portal')
export class CatalogController {
    constructor(
        private readonly getCatalog: GetCatalogUseCase,
        private readonly getArchive: GetArchiveUseCase,
        private readonly archiveAgent: ArchiveAgentUseCase,
        private readonly setProductDepartments: SetProductDepartmentsUseCase,
        private readonly createProduct: CreateProductUseCase,
        private readonly updateProduct: UpdateProductUseCase,
        private readonly createAgent: CreateAgentUseCase,
        private readonly updateAgent: UpdateAgentUseCase,
    ) {}

    @Get('catalog')
    @ApiOperation({
        summary:
            'Catalog: products with their active agents (derived status) and skills (any signed-in user)',
    })
    @ApiResponse({ status: HttpStatus.OK, type: CatalogResponse })
    @unauthorized
    async catalog(): Promise<CatalogResponse> {
        return new CatalogResponse(await this.getCatalog.execute());
    }

    @Get('archive')
    @Roles('developer')
    @ApiOperation({ summary: 'Archived agents and skills (developer)' })
    @ApiResponse({ status: HttpStatus.OK, type: ArchiveResponse })
    @forbidden
    @unauthorized
    async archive(): Promise<ArchiveResponse> {
        return new ArchiveResponse(await this.getArchive.execute());
    }

    @Post('agents/:id/archive')
    @Roles('developer')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Archive an agent in all its products; its skills stay as they are (developer)',
    })
    @ApiResponse({ status: HttpStatus.OK, type: AgentResponse })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    async archiveOne(@Param('id', ParseUUIDPipe) id: string): Promise<AgentResponse> {
        return new AgentResponse(await this.archiveAgent.archive(id));
    }

    @Post('agents/:id/restore')
    @Roles('developer')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Restore an agent; separately archived skills stay archived (developer)',
    })
    @ApiResponse({ status: HttpStatus.OK, type: AgentResponse })
    @badRequest
    @forbidden
    @notFound
    @unauthorized
    async restore(@Param('id', ParseUUIDPipe) id: string): Promise<AgentResponse> {
        return new AgentResponse(await this.archiveAgent.restore(id));
    }

    @Put('products/:id/departments')
    @Roles('admin')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary:
            'Replace the set of departments a product is available to; informational only (admin)',
    })
    @ApiBody({ schema: zodToOpenApi(setProductDepartmentsSchema) })
    @ApiResponse({ status: HttpStatus.OK, type: ProductDepartmentsResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid department ids')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    @errorResponse(HttpStatus.NOT_FOUND, 'Product or department not found')
    @unauthorized
    async setDepartments(
        @Param('id') id: string,
        @Body(new ZodValidationPipe(setProductDepartmentsSchema)) body: SetProductDepartmentsBody,
    ): Promise<ProductDepartmentsResponse> {
        const view = await this.setProductDepartments.execute({
            productId: id,
            departmentIds: body.departmentIds,
        });
        return new ProductDepartmentsResponse(view);
    }

    @Post('products')
    @Roles('admin')
    @ApiOperation({ summary: 'Create a product without agents and departments (admin)' })
    @ApiBody({ schema: zodToOpenApi(productNameSchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: ProductResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid name')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    @errorResponse(HttpStatus.CONFLICT, 'Product name is taken')
    @unauthorized
    async createOneProduct(
        @Body(new ZodValidationPipe(productNameSchema)) body: ProductNameBody,
    ): Promise<ProductResponse> {
        return new ProductResponse(await this.createProduct.execute(body));
    }

    @Patch('products/:id')
    @Roles('admin')
    @ApiOperation({ summary: 'Rename a product; slug stays (admin)' })
    @ApiBody({ schema: zodToOpenApi(productNameSchema) })
    @ApiResponse({ status: HttpStatus.OK, type: ProductResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid name')
    @errorResponse(HttpStatus.FORBIDDEN, 'Requires the admin role')
    @errorResponse(HttpStatus.NOT_FOUND, 'Product not found')
    @errorResponse(HttpStatus.CONFLICT, 'Product name is taken')
    @unauthorized
    async renameProduct(
        @Param('id') id: string,
        @Body(new ZodValidationPipe(productNameSchema)) body: ProductNameBody,
    ): Promise<ProductResponse> {
        return new ProductResponse(await this.updateProduct.execute({ productId: id, ...body }));
    }

    @Post('agents')
    @Roles('developer')
    @ApiOperation({ summary: 'Create an agent in the given products (developer)' })
    @ApiBody({ schema: zodToOpenApi(createAgentSchema) })
    @ApiResponse({ status: HttpStatus.CREATED, type: AgentResponse })
    @errorResponse(HttpStatus.BAD_REQUEST, 'Invalid name or product ids')
    @forbidden
    @errorResponse(HttpStatus.NOT_FOUND, 'Product not found')
    @errorResponse(HttpStatus.CONFLICT, 'Agent name is taken')
    @unauthorized
    async createOneAgent(
        @Body(new ZodValidationPipe(createAgentSchema)) body: CreateAgentBody,
    ): Promise<AgentResponse> {
        return new AgentResponse(await this.createAgent.execute(body));
    }

    @Patch('agents/:id')
    @Roles('developer')
    @ApiOperation({ summary: 'Rename an agent and/or replace its products (developer)' })
    @ApiBody({ schema: zodToOpenApi(updateAgentSchema) })
    @ApiResponse({ status: HttpStatus.OK, type: AgentResponse })
    @badRequest
    @forbidden
    @errorResponse(HttpStatus.NOT_FOUND, 'Agent or product not found')
    @errorResponse(HttpStatus.CONFLICT, 'Agent is archived or the name is taken')
    @unauthorized
    async updateOneAgent(
        @Param('id', ParseUUIDPipe) id: string,
        @Body(new ZodValidationPipe(updateAgentSchema)) body: UpdateAgentBody,
    ): Promise<AgentResponse> {
        return new AgentResponse(await this.updateAgent.execute({ agentId: id, ...body }));
    }
}
