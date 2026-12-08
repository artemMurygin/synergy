import { randomUUID } from 'node:crypto';
import { Controller, Delete, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { Public } from '../../../auth/interface/http/decorators';
import { GetCatalogDetailsUseCase } from '../../application/use-cases/get-catalog-details.use-case';
import { SearchCatalogUseCase } from '../../application/use-cases/search-catalog.use-case';
import { PRICE_POLICY_RAG_CONFIG } from '../../price-policy-rag.config';
import { createCatalogTools } from '../agent/catalog-tools';
import { buildCatalogMcpServer } from './catalog-mcp-server';
import { CatalogMcpTokenGuard } from './catalog-mcp-token.guard';

/**
 * MCP-доступ к каталогу на чтение: Streamable HTTP без сессий, статический токен вместо JWT
 * (`CatalogMcpTokenGuard`). На каждый запрос свои инструменты, сервер и транспорт.
 */
@ApiExcludeController()
@Public()
@UseGuards(CatalogMcpTokenGuard)
@Controller('mcp')
export class CatalogMcpController {
    constructor(
        private readonly search: SearchCatalogUseCase,
        private readonly details: GetCatalogDetailsUseCase,
        private readonly logger: PinoLogger,
    ) {}

    @Post()
    async handlePost(@Req() req: Request, @Res() res: Response): Promise<void> {
        const { base } = PRICE_POLICY_RAG_CONFIG;
        const tools = createCatalogTools(
            {
                search: this.search,
                details: this.details,
                responseMaxChars: base.maxToolResponseChars,
                detailsAllResponseMaxChars: base.maxDetailsAllResponseChars,
            },
            AgentRunContext.create({ userId: 'mcp', threadId: randomUUID() }),
        );
        const server = buildCatalogMcpServer(tools, this.logger);
        const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
            void transport.close();
            void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    }

    @Get()
    @HttpCode(405)
    getNotAllowed(@Res() res: Response): void {
        this.rejectMethod(res);
    }

    @Delete()
    @HttpCode(405)
    deleteNotAllowed(@Res() res: Response): void {
        this.rejectMethod(res);
    }

    rejectMethod(res: Response): void {
        res.status(405).json({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Method not allowed.' },
            id: null,
        });
    }
}
