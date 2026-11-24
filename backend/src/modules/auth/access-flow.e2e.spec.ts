/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { Global, Module, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { InMemoryTransactionRunner } from '../../database/postgres/testing/in-memory-transaction-runner';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import { RequestContextMiddleware } from '../../shared/context/request-context.middleware';
import { DomainEventPublisherPort, type DomainEvent } from '../../shared/ddd';
import { HttpExceptionFilter } from '../../shared/http/http-exception.filter';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { OutboxStorePort } from '../../shared/outbox/application/outbox-store.port';
import { OutboxWakeUpPort } from '../../shared/outbox/application/outbox-wake-up.port';
import { OutboxDomainEventPublisher } from '../../shared/outbox/infrastructure/outbox-domain-event-publisher';
import {
    FakeOutboxClock,
    InMemoryOutboxStore,
} from '../../shared/outbox/testing/in-memory-outbox-store';
import { AgentRunContext } from '../../shared/agent-capability';
import { FilesModule } from '../files/files.module';
import { GetFileUseCase } from '../files/application/get-file.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { ListTasksUseCase } from '../tasks/application/list-tasks.use-case';
import {
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryTaskRepository,
} from '../tasks/application/test-doubles';
import { TaskAttachmentRepository } from '../tasks/domain/ports/task-attachment-repository.port';
import { TaskRepository } from '../tasks/domain/ports/task-repository.port';
import { UserDirectory } from '../tasks/domain/ports/user-directory.port';
import { AuthTaskAccessScopes } from '../tasks/infrastructure/auth-task-access-scopes';
import { RoleBasedTaskAccessPolicy } from '../tasks/infrastructure/role-based-task-access-policy';
import { createTaskTools } from '../tasks/interface/agent/task-tools';
import { TasksModule } from '../tasks/tasks.module';
import { AccessScopeResolver } from './application/access-scope-resolver';
import { ActiveAdminGuard } from './application/active-admin-guard';
import { CreateRoleUseCase } from './application/create-role.use-case';
import { DeleteRoleUseCase } from './application/delete-role.use-case';
import { ReplaceEmployeeRolesUseCase } from './application/replace-employee-roles.use-case';
import { RoleAudit } from './application/role-audit';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakeHierarchy,
    FakeProfiles,
    FakeRoleQuery,
    FakeRoles,
    FakeUsers,
    NOW,
    fakeClock,
} from './application/test-doubles';
import { ACCESS_SCOPE_RESOLVER } from './auth.tokens';
import { AuthModule } from './auth.module';
import { AccessRole } from './domain/access/access-role';
import { RoleName } from './domain/access/role-name';
import { EMPLOYEE_ROLE_ID } from './domain/access/system-roles';
import { AccessTokenService } from './domain/ports/access-token-service.port';
import { Login } from './domain/login';
import { PasswordHash } from './domain/password-hash';
import { User } from './domain/user';
import { JwtAccessTokenService } from './infrastructure/jwt-access-token.service';
import { registerAuthErrorStatuses } from './interface/auth-error-status';
import { JwtAuthGuard } from './interface/http/jwt-auth.guard';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const ADMIN_ROLE = '00000000-0000-4000-8000-000000000001';
const HEAD = '22222222-2222-4222-8222-222222222222';
const ANNA = '33333333-3333-4333-8333-333333333333';
const BORIS = '44444444-4444-4444-8444-444444444444';
const VERA = '55555555-5555-4555-8555-555555555555';
const SECRET = 's'.repeat(40);

/** Department of each user: Anna, Boris and the head share one, Vera is elsewhere. */
const DEPARTMENT = new Map<string, string>([
    [HEAD, 'sales'],
    [ANNA, 'sales'],
    [BORIS, 'sales'],
    [VERA, 'support'],
]);

const fakeLogger = {
    setContext: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

const transactions = new InMemoryTransactionRunner();
const outbox = new InMemoryOutboxStore(new FakeOutboxClock(new Date()));

@Module({
    providers: [{ provide: TransactionRunnerPort, useValue: transactions }],
    exports: [TransactionRunnerPort],
})
class NoDatabaseModule {}

@Global()
@Module({
    imports: [NoDatabaseModule],
    providers: [
        DomainEventRegistry,
        { provide: OutboxStorePort, useValue: outbox },
        { provide: OutboxWakeUpPort, useValue: { wake: () => undefined } },
        { provide: DomainEventPublisherPort, useClass: OutboxDomainEventPublisher },
    ],
    exports: [DomainEventRegistry, DomainEventPublisherPort],
})
class OutboxStubModule {}

@Global()
@Module({
    providers: [{ provide: PinoLogger, useValue: fakeLogger }],
    exports: [PinoLogger],
})
class LoggerStubModule {}

@Module({
    providers: [
        { provide: StoreGeneratedFileUseCase, useValue: {} },
        { provide: GetFileUseCase, useValue: {} },
    ],
    exports: [StoreGeneratedFileUseCase, GetFileUseCase],
})
class NoFilesModule {}

// The auth side: real roles, real resolver over in-memory repositories.
const users = new FakeUsers();
users.adminRoleIds.add(ADMIN_ROLE);
const roles = new FakeRoles();
const profiles = new FakeProfiles();
const hierarchy = new FakeHierarchy(profiles);
const departmentMembers = (userId: string): string[] => {
    const own = DEPARTMENT.get(userId);
    return [...DEPARTMENT.keys()].filter((id) => DEPARTMENT.get(id) === own && own !== undefined);
};
hierarchy.departmentMembers = vi.fn(() => Promise.resolve<string[]>([]));
hierarchy.departmentMembers.mockImplementation((...args: unknown[]) =>
    Promise.resolve(departmentMembers(args[0] as string)),
);
const resolver = new AccessScopeResolver(users, roles, hierarchy);

function systemRole(id: string, name: string, key: 'admin' | 'employee') {
    return AccessRole.restore({
        id,
        name: RoleName.of(name),
        description: '',
        systemKey: key,
        grants:
            key === 'employee'
                ? [
                      { permission: 'tasks.create' },
                      { permission: 'tasks.read', scope: 'own' },
                      { permission: 'tasks.update', scope: 'own' },
                      { permission: 'tasks.delete', scope: 'own' },
                  ]
                : [],
        createdAt: NOW,
        updatedAt: NOW,
    });
}

function addUser(id: string, roleIds: string[] = []) {
    users.byId.set(
        id,
        User.restore({
            id,
            login: Login.of(id.slice(0, 4)),
            passwordHash: PasswordHash.of('h'),
            mustChangePassword: false,
            isActive: true,
            createdAt: NOW,
            passwordChangedAt: NOW,
            roleIds,
        }),
    );
}

@Module({
    providers: [
        {
            provide: AccessTokenService,
            useValue: new JwtAccessTokenService({
                secret: SECRET,
                ttlSeconds: 900,
                clock: { now: () => new Date() },
            }),
        },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
        { provide: PinoLogger, useValue: fakeLogger },
        { provide: ACCESS_SCOPE_RESOLVER, useValue: resolver },
    ],
    exports: [AccessTokenService, ACCESS_SCOPE_RESOLVER],
})
class AuthStubModule {}

describe('access flow: role of a department head, tasks over HTTP and through the agent', () => {
    let app: INestApplication;
    let base: string;
    let storageDir: string;
    let tokens: JwtAccessTokenService;
    const taskRepository = new InMemoryTaskRepository();
    const directory = new FakeUserDirectory(
        [ADMIN, HEAD, ANNA, BORIS, VERA].map((id) => ({ id, login: id.slice(0, 4) })),
    );

    const published: DomainEvent[] = [];
    const audit = new RoleAudit({
        publish: vi.fn((batch: readonly DomainEvent[]) => {
            published.push(...batch);
            return Promise.resolve();
        }),
    });
    const guard = new ActiveAdminGuard(users, new FakeAdminLock(), transactions);
    const createRole = new CreateRoleUseCase(roles, transactions, audit, fakeClock);
    const deleteRole = new DeleteRoleUseCase(
        roles,
        new FakeRoleQuery(roles, users),
        transactions,
        audit,
        fakeClock,
    );
    const replaceRoles = new ReplaceEmployeeRolesUseCase(
        users,
        guard,
        new FakeEmployeeQuery(users, profiles, new FakeDepartments(profiles), roles),
        roles,
        audit,
        fakeClock,
    );

    const bearer = (userId: string): Record<string, string> => ({
        authorization: `Bearer ${tokens.sign({ sub: userId, sid: 's1', mcp: false }).token}`,
    });

    async function listTitles(userId: string): Promise<string[]> {
        const response = await fetch(`${base}/tasks?limit=50&page=0`, { headers: bearer(userId) });
        expect(response.status).toBe(200);
        const body = (await response.json()) as { items: { title: string }[]; total: number };
        expect(body.total).toBe(body.items.length);
        return body.items.map((item) => item.title).sort();
    }

    /** The same question through the agent tool: the same use case and policy as HTTP. */
    async function agentTitles(userId: string): Promise<string[]> {
        const policy = new RoleBasedTaskAccessPolicy(new AuthTaskAccessScopes(resolver));
        const tools = createTaskTools(
            {
                listTasks: new ListTasksUseCase(
                    taskRepository,
                    new InMemoryAttachmentRepository(),
                    directory,
                    policy,
                ),
                users: directory,
            } as never,
            AgentRunContext.create({ userId, threadId: 't' }),
        );
        const raw = (await tools.searchTasks.invoke({} as never)) as string;
        const result = JSON.parse(raw) as { tasks?: { title: string }[] };
        return (result.tasks ?? []).map((task) => task.title).sort();
    }

    beforeAll(async () => {
        registerAuthErrorStatuses();
        roles.byId.set(ADMIN_ROLE, systemRole(ADMIN_ROLE, 'Администратор', 'admin'));
        roles.byId.set(EMPLOYEE_ROLE_ID, systemRole(EMPLOYEE_ROLE_ID, 'Сотрудник', 'employee'));
        addUser(ADMIN, [ADMIN_ROLE]);
        for (const id of [HEAD, ANNA, BORIS, VERA]) addUser(id);

        storageDir = await mkdtemp(join(tmpdir(), 'access-e2e-'));
        tokens = new JwtAccessTokenService({
            secret: SECRET,
            ttlSeconds: 900,
            clock: { now: () => new Date() },
        });
        const moduleRef = await Test.createTestingModule({
            imports: [
                ConfigModule.forRoot({
                    isGlobal: true,
                    ignoreEnvFile: true,
                    ignoreEnvVars: true,
                    load: [
                        () => ({
                            TASKS_STORAGE_DIR: storageDir,
                            TASKS_MAX_FILE_SIZE_MB: 1,
                            TASKS_MAX_FILES_PER_TASK: 2,
                            OPENROUTER_API_KEY: 'test-key',
                        }),
                    ],
                }),
                AuthStubModule,
                LoggerStubModule,
                OutboxStubModule,
                TasksModule,
            ],
        })
            .overrideModule(AuthModule)
            .useModule(AuthStubModule)
            .overrideModule(PostgresModule)
            .useModule(NoDatabaseModule)
            .overrideModule(FilesModule)
            .useModule(NoFilesModule)
            .overrideProvider(TaskRepository)
            .useValue(taskRepository)
            .overrideProvider(TaskAttachmentRepository)
            .useValue(new InMemoryAttachmentRepository())
            .overrideProvider(UserDirectory)
            .useValue(directory)
            .compile();
        app = moduleRef.createNestApplication();
        const context = new RequestContextMiddleware();
        app.use(context.use.bind(context));
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');

        for (const [userId, title] of [
            [ANNA, 'Задача Анны'],
            [BORIS, 'Задача Бориса'],
            [VERA, 'Задача Веры'],
            [HEAD, 'Задача руководителя'],
        ] as const) {
            const response = await fetch(`${base}/tasks`, {
                method: 'POST',
                headers: { ...bearer(userId), 'content-type': 'application/json' },
                body: JSON.stringify({ title, assigneeId: userId }),
            });
            expect(response.status).toBe(201);
        }
    });

    afterAll(async () => {
        await app.close();
        await rm(storageDir, { recursive: true, force: true });
    });

    it('shows a plain employee only their own tasks', async () => {
        expect(await listTitles(HEAD)).toEqual(['Задача руководителя']);
        expect(await agentTitles(HEAD)).toEqual(['Задача руководителя']);
    });

    it('shows the department tasks right after the admin assigns the role, without a new token', async () => {
        const role = await createRole.execute(ADMIN, {
            name: 'Руководитель отдела',
            description: 'Видит задачи отдела',
            grants: [{ permission: 'tasks.read', scope: 'department' }],
        });
        await replaceRoles.execute(ADMIN, HEAD, [role.id]);

        const expected = ['Задача Анны', 'Задача Бориса', 'Задача руководителя'];
        expect(await listTitles(HEAD)).toEqual(expected);
        expect(await agentTitles(HEAD)).toEqual(expected);
        // Another department stays out of reach, and employees still see only their own.
        expect(await listTitles(ANNA)).toEqual(['Задача Анны']);
        expect(published.length).toBeGreaterThan(0);
    });

    it('returns to only own tasks once the role is taken away', async () => {
        await replaceRoles.execute(ADMIN, HEAD, []);

        expect(await listTitles(HEAD)).toEqual(['Задача руководителя']);
        expect(await agentTitles(HEAD)).toEqual(['Задача руководителя']);
        // The freed role can now be deleted.
        const [custom] = [...roles.byId.values()].filter((r) => !r.isSystem);
        await deleteRole.execute(ADMIN, custom.id);
    });
});
