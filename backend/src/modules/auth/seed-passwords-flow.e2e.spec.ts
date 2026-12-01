import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { migrate } from '../../database/postgres/migrator';
import { RequestContextMiddleware } from '../../shared/context/request-context.middleware';
import { DomainEventPublisherPort } from '../../shared/ddd';
import { HttpExceptionFilter } from '../../shared/http/http-exception.filter';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { InMemoryLoginAttemptStore } from './interface/http/testing/in-memory-login-attempt-store';
import { AuthModule } from './auth.module';
import { AUTH_REDIS } from './auth.tokens';
import { AccessTokenService } from './domain/ports/access-token-service.port';
import { LoginAttemptStore } from './domain/ports/login-attempt-store.port';
import { PasswordHash } from './domain/password-hash';
import { PasswordHasher } from './domain/ports/password-hasher.port';

const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
const IVANOV_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

const responseSchema = z.object({
    count: z.number(),
    passwords: z.array(
        z.object({ userId: z.string(), login: z.string(), temporaryPassword: z.string() }),
    ),
});

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('seed passwords: first launch over HTTP', () => {
    const databaseName = `auth_seed_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let directory: string;
    let seedFile: string;
    let client: Client;
    let app: INestApplication;
    let base: string;

    const runAsServerAdmin = async (statement: string): Promise<void> => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(statement);
        await admin.end();
    };

    const writeSeed = (logins: string[]): Promise<void> =>
        writeFile(
            seedFile,
            JSON.stringify({
                departments: [{ id: 'sales', name: 'Продажи', head: IVANOV_ID }],
                users: logins.map((login) => ({
                    ...(login === 'ivanov' ? { id: IVANOV_ID, roles: ['admin'] } : {}),
                    login,
                    lastName: 'Иванов',
                    firstName: 'Иван',
                    departmentId: 'sales',
                })),
            }),
        );

    const claim = (headers: Record<string, string> = {}): Promise<Response> =>
        fetch(`${base}/admin/seed-passwords/claim`, { method: 'POST', headers });

    const countUsers = async (): Promise<number> => {
        const { rowCount } = await client.query('SELECT 1 FROM auth_users');
        return rowCount ?? 0;
    };

    beforeAll(async () => {
        await runAsServerAdmin(`CREATE DATABASE ${databaseName}`);
        const databaseUrl = withDatabase(adminUrl ?? '', databaseName);
        await migrate(databaseUrl);
        client = new Client({ connectionString: databaseUrl });
        await client.connect();
        directory = await mkdtemp(join(tmpdir(), 'seed-flow-'));
        seedFile = join(directory, 'employees.json');

        const values: Record<string, unknown> = {
            POSTGRES_URL: databaseUrl,
            JWT_SECRET: 's'.repeat(40),
            NODE_ENV: 'test',
            AUTH_ALLOWED_ORIGINS: [],
            AUTH_SEED_FILE: seedFile,
            AUTH_SEED_PASSWORDS_FILE: join(directory, 'out', 'passwords.json'),
        };

        @Global()
        @Module({
            providers: [
                { provide: ConfigService, useValue: { get: (key: string) => values[key] } },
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
                { provide: DomainEventRegistry, useValue: new DomainEventRegistry() },
                {
                    provide: DomainEventPublisherPort,
                    useValue: { publish: () => Promise.resolve() },
                },
            ],
            exports: [ConfigService, PinoLogger, DomainEventRegistry, DomainEventPublisherPort],
        })
        class SharedModule {}

        const moduleRef = await Test.createTestingModule({
            imports: [SharedModule, AuthModule],
            providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
        })
            .overrideProvider(AUTH_REDIS)
            .useValue({ status: 'end', disconnect: () => undefined })
            .overrideProvider(LoginAttemptStore)
            .useValue(new InMemoryLoginAttemptStore())
            .compile();
        app = moduleRef.createNestApplication();
        app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');
    }, 120_000);

    afterAll(async () => {
        await app.close();
        await client.end();
        await runAsServerAdmin(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
        await rm(directory, { recursive: true, force: true });
    });

    it('creates nothing when the seed file is missing', async () => {
        const res = await claim();
        expect(res.status).toBe(500);
        expect(await res.json()).toMatchObject({ code: 'SEED_INPUT_INVALID' });
        expect(await countUsers()).toBe(0);
    });

    it('serves exactly one of the concurrent anonymous calls with working passwords', async () => {
        await writeSeed(['ivanov', 'petrov']);

        const responses = await Promise.all([claim(), claim(), claim()]);

        expect(responses.map((res) => res.status).sort()).toEqual([200, 401, 401]);
        expect(await countUsers()).toBe(2);
        const served = responses.find((res) => res.status === 200);
        expect(served?.headers.get('content-disposition')).toContain('seed-passwords.json');
        const body = responseSchema.parse(await served?.json());
        expect(body.passwords.map((entry) => entry.login).sort()).toEqual(['ivanov', 'petrov']);
        const hasher = app.get(PasswordHasher, { strict: false });
        for (const entry of body.passwords) {
            const { rows } = await client.query<{ password_hash: string }>(
                'SELECT password_hash FROM auth_users WHERE id = $1',
                [entry.userId],
            );
            const hash = PasswordHash.of(rows[0]?.password_hash ?? '');
            expect(await hasher.verify(hash, entry.temporaryPassword)).toBe(true);
        }
        expect(await readdir(join(directory, 'out'))).toEqual([]);
    });

    it('stays closed to anonymous calls and lets an admin load new employees', async () => {
        await writeSeed(['ivanov', 'petrov', 'sidorov']);
        expect((await claim()).status).toBe(401);
        expect(await countUsers()).toBe(2);

        const { token } = app
            .get(AccessTokenService, { strict: false })
            .sign({ sub: IVANOV_ID, sid: 's1', mcp: false, rol: ['admin'] });
        const authorization = `Bearer ${token}`;
        const body = responseSchema.parse(await (await claim({ authorization })).json());
        expect(body.passwords.map((entry) => entry.login)).toEqual(['sidorov']);
        expect((await claim({ authorization })).status).toBe(404);
    });
});
