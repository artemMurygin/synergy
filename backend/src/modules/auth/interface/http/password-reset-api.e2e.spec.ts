import { Global, type INestApplication, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../../../database/postgres/database.constants';
import { migrate } from '../../../../database/postgres/migrator';
import { PostgresModule } from '../../../../database/postgres/postgres.module';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { DomainEventPublisherPort } from '../../../../shared/ddd';
import { configureHttp } from '../../../../shared/http/configure-http';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { DomainEventRegistry } from '../../../../shared/outbox/application/domain-event-registry';
import { OutboxStorePort } from '../../../../shared/outbox/application/outbox-store.port';
import { OutboxWakeUpPort } from '../../../../shared/outbox/application/outbox-wake-up.port';
import { OutboxDomainEventPublisher } from '../../../../shared/outbox/infrastructure/outbox-domain-event-publisher';
import { OutboxSettings } from '../../../../shared/outbox/infrastructure/outbox-settings';
import { OutboxStore } from '../../../../shared/outbox/infrastructure/outbox-store';
import { AuthModule } from '../../auth.module';
import { AUTH_REDIS } from '../../auth.tokens';
import { Login } from '../../domain/login';
import { PasswordHash } from '../../domain/password-hash';
import { AccessTokenService } from '../../domain/ports/access-token-service.port';
import { LoginAttemptStore } from '../../domain/ports/login-attempt-store.port';
import { UserRepository } from '../../domain/ports/user-repository.port';
import { User } from '../../domain/user';
import { InMemoryLoginAttemptStore } from './testing/in-memory-login-attempt-store';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const ORIGIN = 'chrome-extension://abc';
const values: Record<string, unknown> = {
    JWT_SECRET: 's'.repeat(40),
    AUTH_ACCESS_TTL: '15m',
    AUTH_REFRESH_TTL: '14d',
    AUTH_REFRESH_GRACE_SECONDS: 10,
    AUTH_LOGIN_MAX_ATTEMPTS: 50,
    AUTH_LOGIN_WINDOW_MINUTES: 15,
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

@Global()
@Module({
    providers: [
        {
            provide: PinoLogger,
            useValue: {
                setContext: () => undefined,
                warn: () => undefined,
                error: () => undefined,
                info: () => undefined,
                debug: () => undefined,
            },
        },
    ],
    exports: [PinoLogger],
})
class FakeLoggerModule {}

/** The real registry, store and publisher of the outbox without the relay that polls the table. */
@Global()
@Module({
    imports: [PostgresModule],
    providers: [
        DomainEventRegistry,
        {
            provide: OutboxSettings,
            useValue: new OutboxSettings({
                pollIntervalMs: 1000,
                batchSize: 10,
                maxAttempts: 3,
                retentionDays: 1,
            }),
        },
        { provide: OutboxStorePort, useClass: OutboxStore },
        { provide: OutboxWakeUpPort, useValue: { wake: () => undefined } },
        { provide: DomainEventPublisherPort, useClass: OutboxDomainEventPublisher },
    ],
    exports: [DomainEventRegistry, DomainEventPublisherPort],
})
class TestOutboxModule {}

describe.skipIf(adminUrl === undefined)('password reset (end to end, PostgreSQL)', () => {
    const dbName = `auth_pwr_e2e_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let app: INestApplication;
    let base: string;
    let tokens: AccessTokenService;
    let adminId: string;

    const adminHeaders = (): Record<string, string> => {
        const { token } = tokens.sign({ sub: adminId, sid: 's1', mcp: false, rol: ['admin'] });
        return { authorization: `Bearer ${token}` };
    };

    const call = (
        method: string,
        path: string,
        options: { body?: unknown; headers?: Record<string, string> } = {},
    ): Promise<Response> =>
        fetch(`${base}${path}`, {
            method,
            headers: {
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
                ...options.headers,
            },
            ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        });

    const admin = (method: string, path: string, body?: unknown): Promise<Response> =>
        call(method, path, { body, headers: adminHeaders() });

    const submit = (login: string, comment?: string): Promise<Response> =>
        call('POST', '/auth/password-reset-requests', { body: { login, comment } });

    async function outboxCount(): Promise<number> {
        const { rows } = await client.query(
            `SELECT count(*)::int AS n FROM outbox_events WHERE event_type = 'auth.password_reset_requested'`,
        );
        return (rows[0] as { n: number }).n;
    }

    async function requestStatuses(userId: string): Promise<string[]> {
        const { rows } = await client.query(
            'SELECT status FROM auth_password_reset_requests WHERE user_id = $1 ORDER BY created_at',
            [userId],
        );
        return (rows as { status: string }[]).map((row) => row.status);
    }

    interface ListBody {
        items: {
            id: string;
            comment: string | null;
            employee: { id: string; login: string };
        }[];
        total: number;
    }
    const listOpen = async (): Promise<ListBody> => {
        const res = await admin('GET', '/admin/password-reset-requests');
        expect(res.status).toBe(200);
        return (await res.json()) as ListBody;
    };

    beforeAll(async () => {
        const root = new Client({ connectionString: adminUrl });
        await root.connect();
        await root.query(`CREATE DATABASE ${dbName}`);
        await root.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        const pool = await createPool(dbUrl);

        const moduleRef = await Test.createTestingModule({
            imports: [FakeConfigModule, FakeLoggerModule, TestOutboxModule, AuthModule],
            providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
        })
            .overrideProvider(PG_POOL)
            .useValue(pool)
            .overrideProvider(AUTH_REDIS)
            .useValue({ status: 'end', disconnect: () => undefined })
            .overrideProvider(LoginAttemptStore)
            .useValue(new InMemoryLoginAttemptStore())
            .compile();
        app = moduleRef.createNestApplication();
        app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
        configureHttp(app as never, { allowedOrigins: [ORIGIN] });
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');
        tokens = moduleRef.get(AccessTokenService);

        adminId = randomUUID();
        await moduleRef.get(UserRepository).save(
            User.createWithTemporaryPassword({
                id: adminId,
                login: Login.of('root'),
                passwordHash: PasswordHash.of('$argon2id$fake'),
                now: new Date(),
            }),
        );
        await client.query(
            "INSERT INTO auth_user_roles (user_id, role_id) SELECT $1, id FROM auth_roles WHERE system_key = 'admin'",
            [adminId],
        );
    }, 60_000);

    afterAll(async () => {
        await app.close();
        await client.end();
        const root = new Client({ connectionString: adminUrl });
        await root.connect();
        await root.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await root.end();
    });

    async function createEmployee(
        login: string,
    ): Promise<{ id: string; temporaryPassword: string; cookie: string }> {
        const res = await admin('POST', '/admin/employees', {
            login,
            lastName: 'Иванов',
            firstName: 'Иван',
        });
        expect(res.status).toBe(201);
        const json = (await res.json()) as { employee: { id: string }; temporaryPassword: string };
        const signIn = await call('POST', '/auth/login', {
            body: { login, password: json.temporaryPassword },
        });
        expect(signIn.status).toBe(200);
        const cookie = signIn.headers.getSetCookie()[0]?.split(';')[0] ?? '';
        return { id: json.employee.id, temporaryPassword: json.temporaryPassword, cookie };
    }

    const refresh = (cookie: string): Promise<Response> =>
        call('POST', '/auth/refresh', { body: {}, headers: { origin: ORIGIN, cookie } });

    it('runs the whole cycle: request, temporary password, rejection, dismissal', async () => {
        const employee = await createEmployee('ivanov');
        const oldPassword = employee.temporaryPassword;

        // 1. The employee asks; a second ask touches the same request and publishes nothing.
        expect((await submit('ivanov', 'забыл пароль')).status).toBe(202);
        expect(await outboxCount()).toBe(1);
        const repeated = await submit('Ivanov');
        expect(repeated.status).toBe(202);
        expect(await repeated.json()).toEqual({ status: 'accepted' });
        expect(await outboxCount()).toBe(1);

        // 2. The administrator sees it with the comment.
        const listed = await listOpen();
        expect(listed.total).toBe(1);
        expect(listed.items[0]).toMatchObject({
            comment: 'забыл пароль',
            employee: { id: employee.id, login: 'ivanov' },
        });

        // 3. A temporary password is issued and the request is closed.
        const reset = await admin('POST', `/admin/employees/${employee.id}/reset-password`);
        expect(reset.status).toBe(200);
        const issued = (await reset.json()) as { temporaryPassword: string };
        expect(issued.temporaryPassword.length).toBeGreaterThanOrEqual(8);
        expect(await requestStatuses(employee.id)).toEqual(['completed']);

        // 4. The old session and the old password no longer work; the new one forces a change.
        expect((await refresh(employee.cookie)).status).toBe(401);
        const withOld = await call('POST', '/auth/login', {
            body: { login: 'ivanov', password: oldPassword },
        });
        expect(withOld.status).toBe(401);
        expect(await withOld.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });
        const withNew = await call('POST', '/auth/login', {
            body: { login: 'ivanov', password: issued.temporaryPassword },
        });
        expect(withNew.status).toBe(200);
        expect(await withNew.json()).toMatchObject({ mustChangePassword: true });
        expect((await listOpen()).total).toBe(0);

        // 5. Another request is rejected; rejecting twice is a conflict.
        expect((await submit('ivanov')).status).toBe(202);
        expect(await outboxCount()).toBe(2);
        const open = (await listOpen()).items[0];
        const rejected = await admin('POST', `/admin/password-reset-requests/${open.id}/reject`);
        expect(rejected.status).toBe(200);
        expect(await rejected.json()).toMatchObject({ id: open.id, status: 'rejected' });
        const again = await admin('POST', `/admin/password-reset-requests/${open.id}/reject`);
        expect(again.status).toBe(409);
        expect(await again.json()).toMatchObject({ code: 'PASSWORD_RESET_REQUEST_CLOSED' });

        // 6. A third request is cancelled by dismissal.
        expect((await submit('ivanov')).status).toBe(202);
        expect((await listOpen()).total).toBe(1);
        const dismissed = await admin('POST', `/admin/employees/${employee.id}/dismiss`);
        expect([dismissed.status, await dismissed.text()]).toEqual([200, expect.any(String)]);
        expect(await requestStatuses(employee.id)).toEqual(['completed', 'rejected', 'cancelled']);
        expect((await listOpen()).total).toBe(0);
    }, 60_000);

    it('answers 202 without a trace for an unknown login', async () => {
        const before = await outboxCount();
        expect((await submit('nobody')).status).toBe(202);
        expect(await outboxCount()).toBe(before);
    });
});
