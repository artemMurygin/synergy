import { Controller, Get, HttpStatus, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it } from 'vitest';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { LOG_REDACT_PATHS } from '../../../../shared/logger/log-redact-paths';
import { AccessTokenService } from '../../../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../../../auth/infrastructure/jwt-access-token.service';
import { JwtAuthGuard } from '../../../auth/interface/http/jwt-auth.guard';
import { Public } from '../../../auth/interface/http/decorators';
import { registerAuthErrorStatuses } from '../../../auth/interface/auth-error-status';
import { registerSiteMonitorErrorStatuses } from '../site-monitor-error-status';
import { SiteMonitorIngestGuard } from './site-monitor-ingest.guard';
import { UseGuards } from '@nestjs/common';

const TOKEN = 'm'.repeat(40);

@Controller('ingest-probe')
@Public()
@UseGuards(SiteMonitorIngestGuard)
class ProbeController {
    @Get()
    ping(): { ok: true } {
        return { ok: true };
    }
}

const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

let app: INestApplication | undefined;

async function start(token: string | undefined): Promise<{ base: string; employeeJwt: string }> {
    registerAuthErrorStatuses();
    registerSiteMonitorErrorStatuses();
    const tokens = new JwtAccessTokenService({
        secret: 's'.repeat(40),
        ttlSeconds: 900,
        clock: { now: () => new Date() },
    });
    const moduleRef = await Test.createTestingModule({
        controllers: [ProbeController],
        providers: [
            SiteMonitorIngestGuard,
            { provide: ConfigService, useValue: { get: () => token } },
            { provide: AccessTokenService, useValue: tokens },
            { provide: APP_GUARD, useClass: JwtAuthGuard },
            { provide: APP_FILTER, useClass: HttpExceptionFilter },
            { provide: PinoLogger, useValue: silent },
        ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
    await app.listen(0);
    const base = (await app.getUrl()).replace('[::1]', 'localhost');
    return { base, employeeJwt: tokens.sign({ sub: 'u1', sid: 's1', mcp: false }).token };
}

afterEach(async () => {
    await app?.close();
    app = undefined;
});

const get = (base: string, authorization?: string): Promise<Response> =>
    fetch(
        `${base}/ingest-probe`,
        authorization === undefined ? {} : { headers: { authorization } },
    );

describe('SiteMonitorIngestGuard', () => {
    it('lets the configured Bearer token in without a user JWT', async () => {
        const { base } = await start(TOKEN);
        expect((await get(base, `Bearer ${TOKEN}`)).status).toBe(HttpStatus.OK);
    });

    it('answers 401 without a header, with a wrong token and with another scheme', async () => {
        const { base } = await start(TOKEN);
        expect((await get(base)).status).toBe(HttpStatus.UNAUTHORIZED);
        expect((await get(base, `Bearer ${'x'.repeat(40)}`)).status).toBe(HttpStatus.UNAUTHORIZED);
        expect((await get(base, `Bearer ${TOKEN}extra`)).status).toBe(HttpStatus.UNAUTHORIZED);
        expect((await get(base, `Basic ${TOKEN}`)).status).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('answers 401 for an employee JWT', async () => {
        const { base, employeeJwt } = await start(TOKEN);
        expect((await get(base, `Bearer ${employeeJwt}`)).status).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('answers 503 SITE_MONITOR_INGEST_DISABLED when the token is not configured', async () => {
        const { base } = await start(undefined);
        const response = await get(base, `Bearer ${TOKEN}`);
        expect(response.status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        expect(await response.json()).toMatchObject({ code: 'SITE_MONITOR_INGEST_DISABLED' });
    });

    it('does not echo the token in the error body', async () => {
        const { base } = await start(TOKEN);
        const response = await get(base, `Bearer ${'x'.repeat(40)}`);
        expect(JSON.stringify(await response.json())).not.toContain('x'.repeat(40));
    });

    it('keeps the Authorization header out of request logs', () => {
        expect(LOG_REDACT_PATHS).toContain('req.headers.authorization');
    });
});
