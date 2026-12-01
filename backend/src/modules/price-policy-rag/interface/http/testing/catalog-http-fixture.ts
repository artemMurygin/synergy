import type { INestApplication, Provider, Type } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { RequestContextMiddleware } from '../../../../../shared/context/request-context.middleware';
import { HttpExceptionFilter } from '../../../../../shared/http/http-exception.filter';
import { AccessTokenService } from '../../../../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../../../../auth/infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from '../../../../auth/interface/auth-error-status';
import { JwtAuthGuard } from '../../../../auth/interface/http/jwt-auth.guard';
import { RolesGuard } from '../../../../auth/interface/http/roles.guard';

const SECRET = 's'.repeat(40);
const fakeLogger = {
    setContext: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

export interface CatalogHttpFixture {
    app: INestApplication;
    base: string;
    bearer(): Record<string, string>;
}

/** Настоящие JwtAuthGuard и фильтр ошибок вокруг контроллера каталога; use case подменяется. */
export async function startCatalogHttpFixture(options: {
    controllers: Type[];
    providers: Provider[];
}): Promise<CatalogHttpFixture> {
    registerAuthErrorStatuses();
    const tokens = new JwtAccessTokenService({
        secret: SECRET,
        ttlSeconds: 900,
        clock: { now: () => new Date() },
    });
    const moduleRef = await Test.createTestingModule({
        controllers: options.controllers,
        providers: [
            ...options.providers,
            { provide: AccessTokenService, useValue: tokens },
            { provide: APP_GUARD, useClass: JwtAuthGuard },
            { provide: APP_GUARD, useClass: RolesGuard },
            { provide: APP_FILTER, useClass: HttpExceptionFilter },
            { provide: PinoLogger, useValue: fakeLogger },
        ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
    await app.listen(0);
    const base = (await app.getUrl()).replace('[::1]', 'localhost');
    return {
        app,
        base,
        bearer: () => {
            const { token } = tokens.sign({
                sub: '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3',
                sid: 's1',
                mcp: false,
                rol: [],
            });
            return { authorization: `Bearer ${token}` };
        },
    };
}
