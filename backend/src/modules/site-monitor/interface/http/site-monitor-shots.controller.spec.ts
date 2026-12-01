import { Readable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { configureHttp } from '../../../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { AccessTokenService } from '../../../auth/domain/ports/access-token-service.port';
import { JwtAuthGuard } from '../../../auth/interface/http/jwt-auth.guard';
import { OpenBlockShotUseCase } from '../../application/open-block-shot.use-case';
import { ShotNotFoundError } from '../../domain/errors';
import { registerSiteMonitorErrorStatuses } from '../site-monitor-error-status';
import { SiteMonitorShotsController } from './site-monitor-shots.controller';

const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('data'),
]);
const silent = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};
const openShot = { execute: vi.fn() };

let app: NestExpressApplication;
let base: string;

beforeEach(async () => {
    registerSiteMonitorErrorStatuses();
    openShot.execute
        .mockReset()
        .mockImplementation(() => Promise.resolve({ stream: Readable.from([PNG]) }));
    const moduleRef = await Test.createTestingModule({
        controllers: [SiteMonitorShotsController],
        providers: [
            { provide: OpenBlockShotUseCase, useValue: openShot },
            { provide: AccessTokenService, useValue: { verify: () => null } },
            { provide: APP_GUARD, useClass: JwtAuthGuard },
            { provide: APP_FILTER, useClass: HttpExceptionFilter },
            { provide: PinoLogger, useValue: silent },
        ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
    configureHttp(app, { allowedOrigins: [] });
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
});

afterEach(async () => {
    await app.close();
});

describe('GET /site-monitor/shots/:token', () => {
    it('serves the PNG without a login and caches it privately for an hour', async () => {
        const response = await fetch(`${base}/site-monitor/shots/tok.en.value`);
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/png');
        expect(response.headers.get('cache-control')).toBe('private, max-age=3600');
        expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);
        expect(openShot.execute).toHaveBeenCalledWith({ token: 'tok.en.value' });
    });

    it('answers 404 for an invalid or expired token', async () => {
        openShot.execute.mockRejectedValue(new ShotNotFoundError());
        const response = await fetch(`${base}/site-monitor/shots/forged`);
        expect(response.status).toBe(404);
        expect(((await response.json()) as { code: string }).code).toBe(
            'SITE_MONITOR_SHOT_NOT_FOUND',
        );
    });
});
