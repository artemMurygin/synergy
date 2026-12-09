/* eslint-disable @typescript-eslint/no-deprecated -- низкоуровневый Server нужен намеренно (D3) */
import { ProtocolError, ProtocolErrorCode, Server } from '@modelcontextprotocol/server';
import type { PinoLogger } from 'nestjs-pino';
import type { CatalogToolHandler } from '../agent/catalog-tools';

const SERVER_INFO = { name: 'catalog', version: '1.0.0' } as const;

/** Предметная ошибка и ошибка аргументов приходят от инструмента текстом вида `{"error": "..."}`. */
function isErrorText(text: string): boolean {
    try {
        const parsed: unknown = JSON.parse(text);
        return typeof parsed === 'object' && parsed !== null && 'error' in parsed;
    } catch {
        return false;
    }
}

/**
 * MCP-сервер каталога (только чтение) поверх обработчиков инструментов агента:
 * аргументы проверяет и тексты ошибок пишет сам `run`, исключение `run` — сбой сервера.
 */
export function buildCatalogMcpServer(
    handlers: readonly CatalogToolHandler[],
    logger: PinoLogger,
): Server {
    const handlerByName = new Map<string, CatalogToolHandler>(
        handlers.map((handler) => [handler.name, handler]),
    );
    const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });

    server.setRequestHandler('tools/list', () => ({
        tools: handlers.map((handler) => ({
            name: handler.name,
            description: handler.description,
            inputSchema: { ...handler.schema, type: 'object' as const },
        })),
    }));

    server.setRequestHandler('tools/call', async (request) => {
        const { name, arguments: args } = request.params;
        const handler = handlerByName.get(name);
        if (handler === undefined) {
            throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${name}`);
        }

        const startedAt = Date.now();
        let text: string | null = null;
        try {
            text = await handler.run(args ?? {});
        } catch (error: unknown) {
            logger.error({ err: error, toolName: name }, 'Catalog MCP tool failed');
        }
        logger.info(
            {
                toolName: name,
                durationMs: Date.now() - startedAt,
                isError: text === null || isErrorText(text),
            },
            'Catalog MCP tool call',
        );
        if (text === null) {
            throw new ProtocolError(ProtocolErrorCode.InternalError, 'Internal error');
        }
        return { content: [{ type: 'text' as const, text }] };
    });

    return server;
}
