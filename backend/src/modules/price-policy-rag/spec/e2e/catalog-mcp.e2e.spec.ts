import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '../../../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../../../auth/infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from '../../../auth/interface/auth-error-status';
import { JwtAuthGuard } from '../../../auth/interface/http/jwt-auth.guard';
import { PasswordChangeGuard } from '../../../auth/interface/http/password-change.guard';
import { RolesGuard } from '../../../auth/interface/http/roles.guard';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import { GetCatalogDetailsUseCase } from '../../application/use-cases/get-catalog-details.use-case';
import { SearchCatalogUseCase } from '../../application/use-cases/search-catalog.use-case';
import { CatalogMcpController } from '../../interface/mcp/catalog-mcp.controller';
import { CatalogMcpTokenGuard } from '../../interface/mcp/catalog-mcp-token.guard';

const SECRET = 'm'.repeat(40);
const JWT_SECRET = 'j'.repeat(40);

interface Rpc {
    result: {
        tools: { name: string }[];
        content: { type: string; text: string }[];
    };
}

let app: INestApplication | undefined;

const emptyOutcome = {
    results: [],
    total: 0,
    facets: { kind: [], level: [], formatGroup: [], organisation: [], courseKind: [] },
    degraded: [],
};

const jwts = new JwtAccessTokenService({
    secret: JWT_SECRET,
    ttlSeconds: 900,
    clock: { now: () => new Date() },
});

async function start(secret: string | undefined): Promise<{
    base: string;
    search: { execute: ReturnType<typeof vi.fn> };
    details: { execute: ReturnType<typeof vi.fn> };
}> {
    registerAuthErrorStatuses();
    const search = { execute: vi.fn().mockResolvedValue(emptyOutcome) };
    const details = { execute: vi.fn().mockResolvedValue({ records: [], notFound: [] }) };
    const moduleRef = await Test.createTestingModule({
        controllers: [CatalogMcpController],
        providers: [
            CatalogMcpTokenGuard,
            { provide: ConfigService, useValue: { get: () => secret } },
            { provide: SearchCatalogUseCase, useValue: search },
            { provide: GetCatalogDetailsUseCase, useValue: details },
            {
                provide: PinoLogger,
                useValue: {
                    setContext: vi.fn(),
                    info: vi.fn(),
                    error: vi.fn(),
                    warn: vi.fn(),
                    debug: vi.fn(),
                },
            },
            { provide: AccessTokenService, useValue: jwts },
            { provide: APP_GUARD, useClass: JwtAuthGuard },
            { provide: APP_GUARD, useClass: PasswordChangeGuard },
            { provide: APP_GUARD, useClass: RolesGuard },
            { provide: APP_FILTER, useClass: HttpExceptionFilter },
        ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    return { base: (await app.getUrl()).replace('[::1]', 'localhost'), search, details };
}

const post = (base: string, body: unknown, authorization?: string): Promise<Response> =>
    fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(authorization === undefined ? {} : { authorization }),
        },
        body: JSON.stringify(body),
    });

async function rpc(response: Response): Promise<Rpc> {
    const text = await response.text();
    const data = text.startsWith('{')
        ? text
        : (text.split('\n').find((l) => l.startsWith('data:')) ?? 'data: {}').slice(5);
    return JSON.parse(data) as Rpc;
}

const call = (id: number, name: string, args: unknown): object => ({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
});

afterEach(async () => {
    await app?.close();
    app = undefined;
});

describe('catalog MCP под глобальными guard приложения', () => {
    it('без заголовка Authorization: 401', async () => {
        const { base } = await start(SECRET);
        const res = await post(base, call(1, 'search_catalog', { query: 'x' }));
        expect(res.status).toBe(401);
    });

    it('чужой токен: 401', async () => {
        const { base } = await start(SECRET);
        const res = await post(
            base,
            call(1, 'search_catalog', { query: 'x' }),
            `Bearer ${'z'.repeat(40)}`,
        );
        expect(res.status).toBe(401);
    });

    it('валидный JWT сотрудника вместо секрета: 401', async () => {
        const { base } = await start(SECRET);
        const jwt = jwts.sign({ sub: 'u1', sid: 's1', mcp: false, rol: [] }).token;
        const res = await post(base, call(1, 'search_catalog', { query: 'x' }), `Bearer ${jwt}`);
        expect(res.status).toBe(401);
    });

    it('секрет не задан: 404 даже с токеном', async () => {
        const { base } = await start(undefined);
        const res = await post(base, call(1, 'search_catalog', { query: 'x' }), `Bearer ${SECRET}`);
        expect(res.status).toBe(404);
    });

    it('с секретом и без JWT: initialize, tools/list, tools/call get_details', async () => {
        const { base, details } = await start(SECRET);
        const auth = `Bearer ${SECRET}`;

        const init = await post(
            base,
            {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: {
                    protocolVersion: '2025-03-26',
                    capabilities: {},
                    clientInfo: { name: 'e2e', version: '1.0.0' },
                },
            },
            auth,
        );
        expect(init.status).toBe(200);
        expect(init.headers.get('mcp-session-id')).toBeNull();
        await init.text();

        const list = await post(base, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, auth);
        expect(list.status).toBe(200);
        const names = (await rpc(list)).result.tools.map((t) => t.name).sort();
        expect(names).toEqual(['get_details', 'search_catalog']);

        const res = await post(
            base,
            call(3, 'get_details', { entity: 'program', ids: ['ПРГ-0012'], fields: ['prices'] }),
            auth,
        );
        expect(res.status).toBe(200);
        const body = await rpc(res);
        expect(body.result.content).toHaveLength(1);
        expect(body.result.content[0]?.type).toBe('text');
        expect(typeof body.result.content[0]?.text).toBe('string');
        expect(details.execute).toHaveBeenCalledTimes(1);
    });

    it('tools/call без query и фильтров: 200 и текст ошибки в результате', async () => {
        const { base, search } = await start(SECRET);
        search.execute.mockRejectedValue(
            new CatalogFilterError('Нужен query или хотя бы один фильтр'),
        );
        const res = await post(base, call(1, 'search_catalog', {}), `Bearer ${SECRET}`);
        expect(res.status).toBe(200);
        const body = await rpc(res);
        expect(body.result.content[0]?.text).toContain('Нужен query');
    });

    it('DELETE: 405', async () => {
        const { base } = await start(SECRET);
        const res = await fetch(`${base}/mcp`, {
            method: 'DELETE',
            headers: { authorization: `Bearer ${SECRET}` },
        });
        expect(res.status).toBe(405);
    });
});
