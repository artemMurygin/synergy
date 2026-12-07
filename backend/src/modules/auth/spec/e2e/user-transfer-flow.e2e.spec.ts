import { randomUUID } from 'node:crypto';
import { Global, type INestApplication, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { RequestContextMiddleware } from '../../../../shared/context/request-context.middleware';
import { DomainEventPublisherPort } from '../../../../shared/ddd';
import { HttpExceptionFilter } from '../../../../shared/http/http-exception.filter';
import { DomainEventRegistry } from '../../../../shared/outbox/application/domain-event-registry';
import { AuthModule } from '../../auth.module';
import { AUTH_REDIS } from '../../auth.tokens';
import { Argon2PasswordHasher } from '../../infrastructure/argon2-password-hasher';
import { LoginAttemptStore } from '../../domain/ports/login-attempt-store.port';
import { InMemoryLoginAttemptStore } from '../../interface/http/testing/in-memory-login-attempt-store';

const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

const IDS = {
    ivanov: 'aaaaaaaa-1111-4111-8111-111111111111',
    petrov: 'aaaaaaaa-2222-4222-8222-222222222222',
    fired: 'aaaaaaaa-3333-4333-8333-333333333333',
    legacy: 'aaaaaaaa-4444-4444-8444-444444444444',
};

interface Node {
    app: INestApplication;
    base: string;
    client: Client;
    database: string;
}

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('user transfer: export, dry run, import, login', () => {
    let source: Node;
    let target: Node;
    let snapshot: { departments: unknown[]; users: { id: string; login: string }[] };

    const runAsServerAdmin = async (statement: string): Promise<void> => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(statement);
        await admin.end();
    };

    const startNode = async (): Promise<Node> => {
        const database = `auth_transfer_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        await runAsServerAdmin(`CREATE DATABASE ${database}`);
        const databaseUrl = withDatabase(adminUrl ?? '', database);
        await migrate(databaseUrl);
        const client = new Client({ connectionString: databaseUrl });
        await client.connect();
        const values: Record<string, unknown> = {
            POSTGRES_URL: databaseUrl,
            JWT_SECRET: 's'.repeat(40),
            NODE_ENV: 'test',
            AUTH_ALLOWED_ORIGINS: [],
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
        const app = moduleRef.createNestApplication();
        app.use(new RequestContextMiddleware().use.bind(new RequestContextMiddleware()));
        await app.listen(0);
        const base = (await app.getUrl()).replace('[::1]', 'localhost');
        return { app, base, client, database };
    };

    const stopNode = async (node: Node | undefined): Promise<void> => {
        if (node === undefined) return;
        await node.app.close();
        await node.client.end();
        await runAsServerAdmin(`DROP DATABASE IF EXISTS ${node.database} WITH (FORCE)`);
    };

    const post = (node: Node, path: string, body: unknown): Promise<Response> =>
        fetch(`${node.base}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: typeof body === 'string' ? body : JSON.stringify(body),
        });

    const login = (node: Node, name: string, password: string): Promise<Response> =>
        post(node, '/auth/login', { login: name, password });

    const countUsers = async (node: Node): Promise<number> =>
        (await node.client.query('SELECT 1 FROM auth_users')).rowCount ?? 0;

    beforeAll(async () => {
        source = await startNode();
        target = await startNode();

        const hasher = new Argon2PasswordHasher();
        const hashOf = async (plain: string): Promise<string> => (await hasher.hash(plain)).value;
        const seeded = await post(source, '/admin/users/import', {
            departments: [
                { id: 'sales', name: 'Продажи', head: IDS.ivanov },
                { id: 'sales-east', name: 'Продажи Восток', parent: 'sales' },
            ],
            users: [
                {
                    id: IDS.ivanov,
                    login: 'ivanov',
                    lastName: 'Иванов',
                    firstName: 'Иван',
                    departmentId: 'sales',
                    position: 'Директор',
                    passwordHash: await hashOf('Ivanov-pass-1'),
                    mustChangePassword: false,
                    roles: ['admin'],
                },
                {
                    id: IDS.petrov,
                    login: 'petrov',
                    lastName: 'Петров',
                    firstName: 'Пётр',
                    departmentId: 'sales-east',
                    passwordHash: await hashOf('Petrov-pass-1'),
                    mustChangePassword: false,
                },
                {
                    id: IDS.fired,
                    login: 'fired',
                    lastName: 'Сидоров',
                    firstName: 'Сидор',
                    departmentId: 'sales-east',
                    passwordHash: await hashOf('Fired-pass-1'),
                    isActive: false,
                },
                { id: IDS.legacy, login: 'legacy', passwordHash: await hashOf('Legacy-pass-1') },
            ],
        });
        expect(seeded.status).toBe(200);
        await source.client.query(
            `INSERT INTO auth_roles (id, name, name_key, description)
             VALUES ($1, 'Кастомная', 'кастомная', 'custom')`,
            [randomUUID()],
        );
        await source.client.query(
            `INSERT INTO auth_user_roles (user_id, role_id)
             SELECT $1, id FROM auth_roles WHERE name_key = 'кастомная'`,
            [IDS.petrov],
        );
    }, 180_000);

    afterAll(async () => {
        await stopNode(source);
        await stopNode(target);
    });

    it('exports departments and users without authorization', async () => {
        const res = await fetch(`${source.base}/admin/users/export`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        snapshot = (await res.json()) as typeof snapshot;
        expect(snapshot.departments).toHaveLength(2);
        expect(snapshot.users.map((user) => user.id).sort()).toEqual(Object.values(IDS).sort());
        expect(JSON.stringify(snapshot)).not.toContain('Кастомная');
    });

    it('dry run reports everything and writes nothing to the target', async () => {
        const res = await post(target, '/admin/users/import?dryRun=true', snapshot);
        expect(res.status).toBe(200);
        const report = (await res.json()) as {
            dryRun: boolean;
            departments: { created: string[] };
            users: { created: unknown[]; skipped: string[] };
        };
        expect(report.dryRun).toBe(true);
        expect(report.departments.created).toHaveLength(2);
        expect(report.users.created).toHaveLength(4);
        expect(await countUsers(target)).toBe(0);
    });

    it('loads for real: same ids, old passwords work, dismissed cannot sign in, no custom role', async () => {
        const res = await post(target, '/admin/users/import', snapshot);
        expect(res.status).toBe(200);
        expect(await countUsers(target)).toBe(4);

        const { rows } = await target.client.query<{ id: string }>('SELECT id FROM auth_users');
        expect(rows.map((row) => row.id).sort()).toEqual(Object.values(IDS).sort());

        expect((await login(target, 'ivanov', 'Ivanov-pass-1')).status).toBe(200);
        expect((await login(target, 'petrov', 'Petrov-pass-1')).status).toBe(200);
        expect((await login(target, 'legacy', 'Legacy-pass-1')).status).toBe(200);
        expect((await login(target, 'fired', 'Fired-pass-1')).status).toBeGreaterThanOrEqual(400);

        const roles = await target.client.query(
            'SELECT 1 FROM auth_roles WHERE system_key IS NULL',
        );
        expect(roles.rowCount).toBe(0);
    });

    it('skips everything on a repeated load', async () => {
        const res = await post(target, '/admin/users/import', snapshot);
        expect(res.status).toBe(200);
        const report = (await res.json()) as {
            departments: { created: string[] };
            users: { created: unknown[]; skipped: string[] };
        };
        expect(report.departments.created).toHaveLength(0);
        expect(report.users.created).toHaveLength(0);
        expect(report.users.skipped).toHaveLength(4);
        expect(await countUsers(target)).toBe(4);
    });

    it('rejects an invalid body with USER_IMPORT_INVALID and creates nothing', async () => {
        const empty = await startNode();
        try {
            const res = await post(empty, '/admin/users/import', {
                departments: [],
                users: [{ login: 'x', passwordHash: 'not-argon', lastName: 'A', firstName: 'B' }],
            });
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ code: 'USER_IMPORT_INVALID' });
            expect(await countUsers(empty)).toBe(0);
        } finally {
            await stopNode(empty);
        }
    }, 120_000);
});
