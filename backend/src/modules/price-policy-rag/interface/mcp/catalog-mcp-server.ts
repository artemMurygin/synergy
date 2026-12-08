/* eslint-disable @typescript-eslint/no-deprecated -- низкоуровневый Server нужен намеренно (D3) */
import { ProtocolError, ProtocolErrorCode, Server } from '@modelcontextprotocol/server';
import { ToolInputParsingException } from '@langchain/core/tools';
import type { PinoLogger } from 'nestjs-pino';
import { CATALOG_TOOL_NAMES } from '../agent/catalog-tools';

/** Инструмент агента каталога в том виде, в котором его отдаёт `createCatalogTools`. */
export interface CatalogMcpTool {
    readonly name: string;
    readonly description: string;
    /** JSON Schema входа (`toModelJsonSchema`). */
    readonly schema: unknown;
    invoke(input: unknown): Promise<unknown>;
}

export type CatalogMcpTools = Readonly<Record<string, CatalogMcpTool | undefined>>;

const SERVER_INFO = { name: 'catalog', version: '1.0.0' } as const;

const toText = (output: unknown): string =>
    typeof output === 'string' ? output : JSON.stringify(output);

/** Предметная ошибка инструмента приходит текстом вида `{"error": "..."}`. */
function isErrorText(text: string): boolean {
    try {
        const parsed: unknown = JSON.parse(text);
        return typeof parsed === 'object' && parsed !== null && 'error' in parsed;
    } catch {
        return false;
    }
}

/**
 * MCP-сервер каталога (только чтение): те же search_catalog и get_details, что у агента.
 * Низкоуровневые обработчики: проверку аргументов и тексты ошибок делает сам `invoke`.
 */
export function buildCatalogMcpServer(tools: CatalogMcpTools, logger: PinoLogger): Server {
    const exposed = new Map<string, CatalogMcpTool>();
    for (const name of CATALOG_TOOL_NAMES) {
        const found = tools[name];
        if (found !== undefined) exposed.set(name, found);
    }

    const server = new Server(SERVER_INFO, { capabilities: { tools: {} } });

    server.setRequestHandler('tools/list', () => ({
        tools: [...exposed.values()].map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.schema as { type: 'object'; [key: string]: unknown },
        })),
    }));

    server.setRequestHandler('tools/call', async (request) => {
        const { name, arguments: args } = request.params;
        const tool = exposed.get(name);
        if (!tool) {
            throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${name}`);
        }

        const startedAt = Date.now();
        let text: string;
        try {
            text = toText(await tool.invoke(args ?? {}));
        } catch (error) {
            if (error instanceof ToolInputParsingException) {
                // Ошибка аргументов - предметный ответ инструмента, не сбой сервера.
                text = JSON.stringify({ error: `Неверные аргументы: ${error.message}` });
                logger.info(
                    { toolName: name, durationMs: Date.now() - startedAt, isError: true },
                    'catalog MCP tool call',
                );
                return { content: [{ type: 'text' as const, text }] };
            }
            logger.error({ err: error, toolName: name }, 'catalog MCP tool failed');
            logger.info(
                { toolName: name, durationMs: Date.now() - startedAt, isError: true },
                'catalog MCP tool call',
            );
            throw new ProtocolError(ProtocolErrorCode.InternalError, 'Internal error');
        }
        logger.info(
            { toolName: name, durationMs: Date.now() - startedAt, isError: isErrorText(text) },
            'catalog MCP tool call',
        );
        return { content: [{ type: 'text' as const, text }] };
    });

    return server;
}
