import { NotFoundException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../../../../shared/config/env.schema';
import { CatalogMcpTokenGuard } from '../../../interface/mcp/catalog-mcp-token.guard';

const TOKEN = 'm'.repeat(40);

function guard(secret: string | undefined): CatalogMcpTokenGuard {
    const config = { get: () => secret } as unknown as ConfigService<
        Pick<Env, 'CATALOG_MCP_TOKEN'>,
        true
    >;
    return new CatalogMcpTokenGuard(config);
}

function ctx(authorization?: string): ExecutionContext {
    return {
        switchToHttp: () => ({
            getRequest: () => ({ headers: authorization === undefined ? {} : { authorization } }),
        }),
    } as unknown as ExecutionContext;
}

describe('CatalogMcpTokenGuard', () => {
    it('lets the configured Bearer token in', () => {
        expect(guard(TOKEN).canActivate(ctx(`Bearer ${TOKEN}`))).toBe(true);
    });

    it('throws NotFound for any request when the token is not configured', () => {
        expect(() => guard(undefined).canActivate(ctx(`Bearer ${TOKEN}`))).toThrow(
            NotFoundException,
        );
        expect(() => guard(undefined).canActivate(ctx())).toThrow(NotFoundException);
        expect(() => guard('').canActivate(ctx(`Bearer ${TOKEN}`))).toThrow(NotFoundException);
    });

    it('throws Unauthorized without a header, with another scheme or a wrong token', () => {
        const g = guard(TOKEN);
        expect(() => g.canActivate(ctx())).toThrow(UnauthorizedException);
        expect(() => g.canActivate(ctx(`Basic ${TOKEN}`))).toThrow(UnauthorizedException);
        expect(() => g.canActivate(ctx(`Bearer ${'x'.repeat(40)}`))).toThrow(UnauthorizedException);
        expect(() => g.canActivate(ctx(`Bearer ${TOKEN}extra`))).toThrow(UnauthorizedException);
    });

    it('throws Unauthorized for an employee JWT', () => {
        const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2ln';
        expect(() => guard(TOKEN).canActivate(ctx(`Bearer ${jwt}`))).toThrow(UnauthorizedException);
    });

    it('does not echo the token in the error message', () => {
        try {
            guard(TOKEN).canActivate(ctx(`Bearer ${'x'.repeat(40)}`));
            expect.unreachable();
        } catch (error) {
            expect(JSON.stringify((error as UnauthorizedException).getResponse())).not.toContain(
                'x'.repeat(40),
            );
        }
    });
});
