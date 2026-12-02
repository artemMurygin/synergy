import { Controller, Get, Global, type INestApplication, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
    PASSWORD_RESET_REQUESTED_EVENT_TYPE,
    PasswordResetRequestedEvent,
} from './contracts/password-reset-requested.event';
import { Test, type TestingModule } from '@nestjs/testing';
import { APP_FILTER } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../database/postgres/database.constants';
import { configureHttp } from '../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../shared/http/http-exception.filter';
import { RequestContextMiddleware } from '../../shared/context/request-context.middleware';
import { FakeSessions, FakeUsers } from './application/test-doubles';
import { LoginAttemptStore } from './domain/ports/login-attempt-store.port';
import { AuthSessionRepository } from './domain/ports/auth-session-repository.port';
import { UserRepository } from './domain/ports/user-repository.port';
import { SeedDirectoryUseCase } from './application/seed-users.use-case';
import { AUTH_CONFIG } from './auth.config';
import { AuthModule } from './auth.module';
import { ListDepartmentsUseCase } from './application/list-departments.use-case';
import { GetOrgPositionUseCase } from './application/get-org-position.use-case';
import { ListDepartmentMembersUseCase } from './application/list-department-members.use-case';
import { ListOrgEmployeesUseCase } from './application/list-org-employees.use-case';
import { OrgStructureReaderPort } from './domain/ports/org-structure-reader.port';
import { ListEmployeesUseCase } from './application/list-employees.use-case';
import { AccessScopeResolver } from './application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER, AUTH_REDIS } from './auth.tokens';
import { InMemoryLoginAttemptStore } from './interface/http/testing/in-memory-login-attempt-store';
import { InMemoryTransactionRunner } from '../../database/postgres/testing/in-memory-transaction-runner';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../shared/ddd';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { ListOpenPasswordResetRequestsUseCase } from './application/list-open-password-reset-requests.use-case';
import { RejectPasswordResetRequestUseCase } from './application/reject-password-reset-request.use-case';
import { ResetEmployeePasswordUseCase } from './application/reset-employee-password.use-case';
import { SubmitPasswordResetRequestUseCase } from './application/submit-password-reset-request.use-case';
import { PasswordResetRequestQueryPort } from './domain/ports/password-reset-request-query.port';
import { PasswordResetRequestRepositoryPort } from './domain/ports/password-reset-request-repository.port';
import { AdminPasswordResetRequestsController } from './interface/http/admin-password-reset-requests.controller';
import { PasswordResetThrottlerGuard } from './interface/http/password-reset-throttler.guard';
import { ClaimSeedPasswordsUseCase } from './application/claim-seed-passwords.use-case';
import { SeedPasswordVaultPort } from './domain/ports/seed-password-vault.port';
import { SeedInputSourcePort } from './application/seed-input-source.port';
import { AdminSeedPasswordsController } from './interface/http/admin-seed-passwords.controller';

const ORIGIN = 'chrome-extension://abc';
const values: Record<string, unknown> = {
    JWT_SECRET: 's'.repeat(40),
    AUTH_ALLOWED_ORIGINS: [ORIGIN],
    REDIS_HOST: 'localhost',
    REDIS_PORT: 6379,
    REDIS_DB: 0,
};

@Global()
@Module({
    providers: [{ provide: ConfigService, useValue: { get: (key: string) => values[key] } }],
    exports: [ConfigService],
})
class FakeConfigModule {}

const registry = new DomainEventRegistry();

/** Stands in for the global logger module of the app: AuthModule injects PinoLogger. */
@Global()
@Module({
    providers: [
        {
            provide: PinoLogger,
            useValue: {
                setContext: () => undefined,
                info: () => undefined,
                warn: () => undefined,
                error: () => undefined,
                debug: () => undefined,
            },
        },
    ],
    exports: [PinoLogger],
})
class FakeLoggerModule {}

/** Stands in for the global OutboxModule: the registry and the publisher the auth module injects. */
@Global()
@Module({
    providers: [
        { provide: DomainEventRegistry, useValue: registry },
        { provide: DomainEventPublisherPort, useValue: { publish: () => Promise.resolve() } },
    ],
    exports: [DomainEventRegistry, DomainEventPublisherPort],
})
class FakeOutboxModule {}

@Controller('probe')
class ProbeController {
    @Get()
    protectedRoute(): { ok: true } {
        return { ok: true };
    }
}

describe('AuthModule', () => {
    let app: INestApplication;
    let base: string;
    let moduleRef: TestingModule;
    const users = new FakeUsers();

    beforeAll(async () => {
        moduleRef = await Test.createTestingModule({
            imports: [FakeConfigModule, FakeLoggerModule, FakeOutboxModule, AuthModule],
            controllers: [ProbeController],
            providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
        })
            .overrideProvider(PG_POOL)
            .useValue({ end: () => Promise.resolve() })
            .overrideProvider(AUTH_REDIS)
            .useValue({ status: 'end', disconnect: () => undefined })
            .overrideProvider(LoginAttemptStore)
            .useValue(new InMemoryLoginAttemptStore())
            .overrideProvider(UserRepository)
            .useValue(users)
            .overrideProvider(AuthSessionRepository)
            .useValue(new FakeSessions())
            .overrideProvider(TransactionRunnerPort)
            .useValue(new InMemoryTransactionRunner())
            .compile();
        app = moduleRef.createNestApplication();
        app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
        configureHttp(app as never, { allowedOrigins: [ORIGIN] });
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');
        await moduleRef.get(SeedDirectoryUseCase).execute({
            departments: [],
            users: [{ login: 'anna', password: 'temporary-1' }],
        });
    });

    afterAll(async () => {
        await app.close();
    });

    async function post(
        path: string,
        body: unknown,
        headers: Record<string, string> = {},
    ): Promise<Response> {
        return fetch(`${base}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
    }

    it('exports the directory use cases for other modules', () => {
        const exported = Reflect.getMetadata('exports', AuthModule) as unknown[];
        expect(exported).toEqual(
            expect.arrayContaining([ListEmployeesUseCase, ListDepartmentsUseCase]),
        );
    });

    it('exports the org structure use cases and resolves them with the reader', () => {
        const exported = Reflect.getMetadata('exports', AuthModule) as unknown[];
        const useCases = [
            GetOrgPositionUseCase,
            ListOrgEmployeesUseCase,
            ListDepartmentMembersUseCase,
        ];
        expect(exported).toEqual(expect.arrayContaining(useCases));
        for (const useCase of useCases) {
            expect(moduleRef.get(useCase)).toBeInstanceOf(useCase);
        }
        expect(moduleRef.get(OrgStructureReaderPort)).toBeDefined();
    });

    it('exports the access scope facade under ACCESS_SCOPE_RESOLVER', () => {
        const exported = Reflect.getMetadata('exports', AuthModule) as unknown[];
        expect(exported).toContain(ACCESS_SCOPE_RESOLVER);
        expect(moduleRef.get(ACCESS_SCOPE_RESOLVER as never)).toBeInstanceOf(AccessScopeResolver);
    });

    it('resolves the password reset use cases, ports, guard and controller', () => {
        for (const token of [
            SubmitPasswordResetRequestUseCase,
            ListOpenPasswordResetRequestsUseCase,
            RejectPasswordResetRequestUseCase,
            ResetEmployeePasswordUseCase,
            PasswordResetThrottlerGuard,
            AdminPasswordResetRequestsController,
            PasswordResetRequestRepositoryPort,
            PasswordResetRequestQueryPort,
        ]) {
            expect(moduleRef.get(token as never)).toBeDefined();
        }
    });

    it('wires the seed passwords claim, closed to anonymous calls once there are users', async () => {
        expect(moduleRef.get(ClaimSeedPasswordsUseCase)).toBeDefined();
        expect(moduleRef.get(AdminSeedPasswordsController)).toBeDefined();
        expect(moduleRef.get(SeedPasswordVaultPort)).toBeDefined();
        expect(moduleRef.get(SeedInputSourcePort)).toBeDefined();
        expect((await post('/admin/seed-passwords/claim', {})).status).toBe(401);
    });

    it('registers auth.password_reset_requested in the event registry', () => {
        const restored = registry.restore({
            id: randomUUID(),
            eventType: PASSWORD_RESET_REQUESTED_EVENT_TYPE,
            aggregateId: randomUUID(),
            payload: {
                requestId: randomUUID(),
                userId: randomUUID(),
                requestedAt: new Date().toISOString(),
            },
            metadata: { timestamp: Date.now(), correlationId: randomUUID() },
        });
        expect(restored).toBeInstanceOf(PasswordResetRequestedEvent);
    });

    it('keeps every route closed by default, including ones from other modules', async () => {
        const response = await fetch(`${base}/probe`);
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ code: 'TOKEN_INVALID' });
    });

    it('serves the full cookie flow end to end', async () => {
        const login = await post('/auth/login', { login: 'anna', password: 'temporary-1' });
        expect(login.status).toBe(200);
        const first = (await login.json()) as { accessToken: string; mustChangePassword: boolean };
        expect(first.mustChangePassword).toBe(true);
        const cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';
        expect(cookie).toMatch(/^mh_refresh=.+/);

        const blocked = await fetch(`${base}/probe`, {
            headers: { authorization: `Bearer ${first.accessToken}` },
        });
        expect(blocked.status).toBe(403);
        expect(await blocked.json()).toMatchObject({ code: 'PASSWORD_CHANGE_REQUIRED' });

        const refreshed = await post('/auth/refresh', {}, { origin: ORIGIN, cookie });
        expect(refreshed.status).toBe(200);
        const rotated = refreshed.headers.getSetCookie()[0]?.split(';')[0] ?? '';
        expect(rotated).not.toBe(cookie);

        const weak = await post(
            '/auth/change-password',
            { currentPassword: 'temporary-1', newPassword: 'short' },
            { authorization: `Bearer ${first.accessToken}` },
        );
        expect(weak.status).toBe(422);
        expect(await weak.json()).toMatchObject({ code: 'WEAK_PASSWORD' });

        const logout = await post('/auth/logout', {}, { origin: ORIGIN, cookie: rotated });
        expect(logout.status).toBe(204);
        const after = await post('/auth/refresh', {}, { origin: ORIGIN, cookie: rotated });
        expect(after.status).toBe(401);
    });

    it('maps credential failures and the rate limit to the contract statuses', async () => {
        const body = { login: 'anna', password: 'wrong-password-1' };
        for (let attempt = 1; attempt < AUTH_CONFIG.base.loginMaxAttempts; attempt += 1) {
            const response = await post('/auth/login', body, { 'x-client-type': 'desktop' });
            expect(response.status).toBe(401);
        }
        const limited = await post('/auth/login', body, { 'x-client-type': 'desktop' });
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('rejects a refresh from a foreign origin', async () => {
        const response = await post(
            '/auth/refresh',
            {},
            { origin: 'https://evil.example', cookie: 'mh_refresh=x' },
        );
        expect(response.status).toBe(403);
    });
});
