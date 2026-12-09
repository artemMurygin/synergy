import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GetCatalogDetailsUseCase } from '../../../application/use-cases/get-catalog-details.use-case';
import { SearchCatalogUseCase } from '../../../application/use-cases/search-catalog.use-case';
import { CatalogMcpController } from '../../../interface/mcp/catalog-mcp.controller';
import { CatalogMcpTokenGuard } from '../../../interface/mcp/catalog-mcp-token.guard';

const TOKEN = 'c'.repeat(40);
interface Rpc {
    result: {
        tools: { name: string; description: string; inputSchema: unknown }[];
        content: { type: string; text: string }[];
        capabilities: { tools?: unknown };
    };
    error?: { message: string };
}

let app: INestApplication | undefined;

const outcome = {
    results: [],
    total: 0,
    facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
    degraded: [],
};

async function start(): Promise<{ base: string; search: { execute: ReturnType<typeof vi.fn> } }> {
    const search = { execute: vi.fn().mockResolvedValue(outcome) };
    const details = { execute: vi.fn().mockResolvedValue({ records: [], notFound: [] }) };
    const moduleRef = await Test.createTestingModule({
        controllers: [CatalogMcpController],
        providers: [
            CatalogMcpTokenGuard,
            { provide: ConfigService, useValue: { get: () => TOKEN } },
            { provide: SearchCatalogUseCase, useValue: search },
            { provide: GetCatalogDetailsUseCase, useValue: details },
            { provide: PinoLogger, useValue: { info: vi.fn(), error: vi.fn() } },
        ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    return { base: (await app.getUrl()).replace('[::1]', 'localhost'), search };
}

const post = (base: string, body: unknown, token: string | null = TOKEN): Promise<Response> =>
    fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
    });

/** Ответ Streamable HTTP бывает JSON или одним SSE-событием. */
async function rpc(response: Response): Promise<Rpc> {
    const text = await response.text();
    const data = text.startsWith('{')
        ? text
        : (text.split('\n').find((l) => l.startsWith('data:')) ?? 'data: {}').slice(5);
    return JSON.parse(data) as Rpc;
}

afterEach(async () => {
    await app?.close();
    app = undefined;
});

describe('CatalogMcpController', () => {
    it('initialize: 200, capabilities.tools, без заголовка сессии', async () => {
        const { base } = await start();
        const res = await post(base, {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
                protocolVersion: '2025-06-18',
                capabilities: {},
                clientInfo: { name: 'test', version: '1' },
            },
        });
        expect(res.status).toBe(200);
        expect(res.headers.get('mcp-session-id')).toBeNull();
        expect((await rpc(res)).result.capabilities.tools).toBeDefined();
    });

    it('tools/list отдельным запросом без сессии', async () => {
        const { base } = await start();
        const res = await post(base, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
        expect(res.status).toBe(200);
        const names = (await rpc(res)).result.tools.map((t) => t.name);
        expect(names.sort()).toEqual(['get_details', 'search_catalog']);
    });

    it('tools/call search_catalog вызывает use case и возвращает текст', async () => {
        const { base, search } = await start();
        const res = await post(base, {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'search_catalog', arguments: { query: 'психология' } },
        });
        expect(res.status).toBe(200);
        const body = await rpc(res);
        expect(body.result.content[0].type).toBe('text');
        expect(JSON.parse(body.result.content[0].text)).toHaveProperty('results');
        expect(search.execute).toHaveBeenCalledTimes(1);
    });

    it('без токена и с чужим токеном - 401', async () => {
        const { base } = await start();
        const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
        expect((await post(base, body, null)).status).toBe(401);
        expect((await post(base, body, 'x'.repeat(40))).status).toBe(401);
    });

    it.each(['GET', 'DELETE'])('%s /mcp - 405 с JSON-RPC ошибкой', async (method) => {
        const { base } = await start();
        const res = await fetch(`${base}/mcp`, {
            method,
            headers: { authorization: `Bearer ${TOKEN}` },
        });
        expect(res.status).toBe(405);
        expect(await res.json()).toEqual({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Method not allowed.' },
            id: null,
        });
    });
});
