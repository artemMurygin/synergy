import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { JSONRPCMessage } from '@modelcontextprotocol/server';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import {
    createCatalogToolHandlers,
    createCatalogTools,
} from '../../../interface/agent/catalog-tools';
import { buildCatalogMcpServer } from '../../../interface/mcp/catalog-mcp-server';

interface Rpc {
    result: {
        tools: { name: string; description: string; inputSchema: unknown }[];
        content: { type: string; text: string }[];
        capabilities: { tools?: unknown };
    };
    error?: { message: string };
}

interface FakeDeps {
    search: { execute: ReturnType<typeof vi.fn> };
    details: { execute: ReturnType<typeof vi.fn> };
    responseMaxChars: number;
    detailsAllResponseMaxChars: number;
}

interface Connected {
    request: (method: string, params?: unknown) => Promise<Rpc>;
    logger: { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
    tools: ReturnType<typeof createCatalogTools>;
    deps: FakeDeps;
}

function fakeDeps(overrides: { search?: () => unknown; details?: () => unknown } = {}): FakeDeps {
    const outcome = {
        results: [],
        total: 0,
        facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
        degraded: [],
    };
    return {
        search: { execute: vi.fn(overrides.search ?? (() => Promise.resolve(outcome))) },
        details: {
            execute: vi.fn(
                overrides.details ?? (() => Promise.resolve({ records: [], notFound: [] })),
            ),
        },
        responseMaxChars: 20000,
        detailsAllResponseMaxChars: 40000,
    };
}

async function connect(deps = fakeDeps()): Promise<Connected> {
    const logger = { info: vi.fn(), error: vi.fn() };
    const tools = createCatalogTools(
        deps as never,
        AgentRunContext.create({ userId: 'mcp', threadId: 't-1' }),
    );
    const handlers = createCatalogToolHandlers(deps as never);
    const server = buildCatalogMcpServer(Object.values(handlers), logger as unknown as PinoLogger);
    const [client, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);

    const pending = new Map<number, (m: JSONRPCMessage) => void>();
    client.onmessage = (m) => {
        const id = (m as { id?: number }).id;
        if (id !== undefined) pending.get(id)?.(m);
    };
    await client.start();
    let nextId = 1;
    const request = (method: string, params?: unknown): Promise<Rpc> =>
        new Promise((resolve) => {
            const id = nextId++;
            pending.set(id, (m) => {
                resolve(m as unknown as Rpc);
            });
            void client.send({ jsonrpc: '2.0', id, method, params } as JSONRPCMessage);
        });
    await request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
    });
    await client.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return { request, logger, tools, deps };
}

describe('buildCatalogMcpServer', () => {
    it('tools/list отдаёт ровно search_catalog и get_details с описанием и схемой агента', async () => {
        const { request, tools } = await connect();
        const res = await request('tools/list');
        const list = res.result.tools;
        expect(list.map((t) => t.name).sort()).toEqual(['get_details', 'search_catalog']);
        for (const t of list) {
            const source = tools[t.name as 'search_catalog'];
            expect(t.description).toBe(source.description);
            expect(t.inputSchema).toEqual(source.schema);
        }
    });

    it('tools/call возвращает один текстовый блок с ответом инструмента', async () => {
        const deps = fakeDeps();
        const { request, tools } = await connect(deps);
        const args = { query: 'психология', kind: 'program' };
        const expected = await tools.search_catalog.invoke(args);
        const res = await request('tools/call', { name: 'search_catalog', arguments: args });
        expect(res.result.content).toEqual([{ type: 'text', text: expected }]);
        expect(typeof expected).toBe('string');
    });

    it('ошибка аргументов приходит текстом, а не ошибкой протокола', async () => {
        const { request } = await connect();
        const res = await request('tools/call', {
            name: 'search_catalog',
            arguments: { query: 'x', limit: 999 },
        });
        expect(res.error).toBeUndefined();
        expect(res.result.content).toHaveLength(1);
        expect(res.result.content[0].type).toBe('text');
        expect(JSON.parse(res.result.content[0].text)).toHaveProperty('error');
    });

    it('неверный тип аргумента: подробный текст проверки Zod, не ошибка протокола, isError в лог', async () => {
        const deps = fakeDeps();
        const { request, logger } = await connect(deps);
        const handlers = createCatalogToolHandlers(deps as never);
        const bad = [
            { name: 'search_catalog', arguments: { query: 123 } },
            { name: 'search_catalog', arguments: { query: 'x', filters: 'bad' } },
            { name: 'get_details', arguments: { entity: 'program', ids: 'ПРГ-0012' } },
            { name: 'get_details', arguments: { entity: 1 } },
        ];
        for (const params of bad) {
            const res = await request('tools/call', params);
            expect(res.error).toBeUndefined();
            const expected = await handlers[params.name as 'search_catalog'].run(params.arguments);
            expect(res.result.content).toEqual([{ type: 'text', text: expected }]);
            expect(expected).not.toContain('Received tool input');
            expect(expected).not.toMatch(/\bat \S+:\d+/);
        }
        expect(logger.error).not.toHaveBeenCalled();
        const infos = logger.info.mock.calls.map((c) => c[0] as Record<string, unknown>);
        expect(infos).toHaveLength(bad.length);
        expect(infos.every((entry) => entry.isError === true)).toBe(true);
    });

    it('arguments отсутствуют: вызывается run({})', async () => {
        const { request } = await connect();
        const res = await request('tools/call', { name: 'get_details' });
        expect(res.error).toBeUndefined();
        expect(JSON.parse(res.result.content[0].text)).toHaveProperty('error');
    });

    it('неизвестное имя - ошибка протокола', async () => {
        const { request } = await connect();
        const res = await request('tools/call', { name: 'update_price', arguments: {} });
        expect(res.result as unknown).toBeUndefined();
        expect(res.error?.message).toContain('update_price');
    });

    it('исключение в run - ошибка протокола без деталей, error в лог', async () => {
        const deps = fakeDeps({
            search: () => Promise.reject(new Error('db password leaked: secret')),
        });
        const { request, logger } = await connect(deps);
        const res = await request('tools/call', {
            name: 'search_catalog',
            arguments: { query: 'x' },
        });
        expect(res.error).toBeDefined();
        expect(JSON.stringify(res)).not.toContain('secret');
        expect(logger.error).toHaveBeenCalledTimes(1);
        expect(logger.info.mock.calls[0][0]).toMatchObject({ isError: true });
    });

    it('info на вызов: toolName, durationMs, isError', async () => {
        const { request, logger } = await connect();
        await request('tools/call', { name: 'search_catalog', arguments: { query: 'x' } });
        await request('tools/call', {
            name: 'search_catalog',
            arguments: { query: 'x', limit: 999 },
        });
        const calls = logger.info.mock.calls.map((c) => c[0] as Record<string, unknown>);
        expect(calls[0]).toMatchObject({ toolName: 'search_catalog', isError: false });
        expect(typeof calls[0].durationMs).toBe('number');
        expect(calls[1]).toMatchObject({ toolName: 'search_catalog', isError: true });
        expect(JSON.stringify(calls)).not.toContain('"x"');
    });
});
