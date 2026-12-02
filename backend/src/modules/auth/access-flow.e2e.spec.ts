/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { Global, Module, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { InMemoryObjectStorage } from '../files/application/test-doubles';
import { ObjectStoragePort } from '../files/domain/ports/object-storage.port';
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
import { SearchPeopleTasksUseCase } from '../tasks/application/search-people-tasks.use-case';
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
import { DismissEmployeeUseCase } from './application/dismiss-employee.use-case';
import { RestoreEmployeeUseCase } from './application/restore-employee.use-case';
import { UpdateDepartmentUseCase } from './application/update-department.use-case';
import { ReplaceEmployeeRolesUseCase } from './application/replace-employee-roles.use-case';
import { RoleAudit } from './application/role-audit';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeEmployeeQuery,
    FakeHierarchy,
    FakeProfiles,
    FakeRoleQuery,
    FakePasswordResetRequests,
    FakeRoles,
    FakeSessions,
    FakeUsers,
    NOW,
    fakeClock,
} from './application/test-doubles';
import { ACCESS_SCOPE_RESOLVER } from './auth.tokens';
import { AuthModule } from './auth.module';
import { ListDepartmentMembersUseCase } from './application/list-department-members.use-case';
import { Department } from './domain/department';
import { DepartmentName } from './domain/department-name';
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
const CARL = '66666666-6666-4666-8666-666666666666';
const NEW_HEAD = '77777777-7777-4777-8777-777777777777';
const SECRET = 's'.repeat(40);

/** Department of each user: Anna, Boris and the head share one, Carl is in its child, Vera is elsewhere. */
const DEPARTMENT = new Map<string, string>([
    [HEAD, 'sales'],
    [ANNA, 'sales'],
    [BORIS, 'sales'],
    [CARL, 'sales-east'],
    [VERA, 'support'],
    [NEW_HEAD, 'support'],
]);
/** Department tree: `sales-east` is nested in `sales`. */
const PARENT = new Map<string, string>([['sales-east', 'sales']]);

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
        // Task attachments go to object storage; in memory here.
        { provide: ObjectStoragePort, useValue: new InMemoryObjectStorage() },
        { provide: StoreGeneratedFileUseCase, useValue: {} },
        { provide: GetFileUseCase, useValue: {} },
    ],
    exports: [ObjectStoragePort, StoreGeneratedFileUseCase, GetFileUseCase],
})
class NoFilesModule {}

// The auth side: real roles, real resolver over in-memory repositories.
const users = new FakeUsers();
users.adminRoleIds.add(ADMIN_ROLE);
const roles = new FakeRoles();
const profiles = new FakeProfiles();
const hierarchy = new FakeHierarchy();
const departmentsRepo = new FakeDepartments(profiles);
/** Subordinates as the SQL query does: the whole subtree of the departments the user heads. */
const subordinates = (userId: string): string[] => {
    const roots = [...departmentsRepo.byId.values()]
        .filter((d) => d.headUserId === userId)
        .map((d) => d.id);
    const subtree = new Set<string>(roots);
    for (let grew = true; grew;) {
        grew = false;
        for (const [child, parent] of PARENT) {
            if (subtree.has(parent) && !subtree.has(child)) {
                subtree.add(child);
                grew = true;
            }
        }
    }
    return [...DEPARTMENT.keys()].filter(
        (id) => id !== userId && subtree.has(DEPARTMENT.get(id) ?? ''),
    );
};
hierarchy.subordinatesOf.mockImplementation((userId: string) =>
    Promise.resolve(subordinates(userId)),
);
const departmentMembers = (userId: string): string[] => {
    const own = DEPARTMENT.get(userId);
    return [...DEPARTMENT.keys()].filter((id) => DEPARTMENT.get(id) === own && own !== undefined);
};
hierarchy.departmentMembers.mockImplementation((userId: string) =>
    Promise.resolve(departmentMembers(userId)),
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
        {
            provide: ListDepartmentMembersUseCase,
            useValue: { execute: () => Promise.resolve({ members: [], unknownDepartmentIds: [] }) },
        },
    ],
    exports: [AccessTokenService, ACCESS_SCOPE_RESOLVER, ListDepartmentMembersUseCase],
})
class AuthStubModule {}

describe('access flow: role of a department head, tasks over HTTP and through the agent', () => {
    let app: INestApplication;
    let base: string;
    let tokens: JwtAccessTokenService;
    const taskRepository = new InMemoryTaskRepository();
    const directory = new FakeUserDirectory(
        [ADMIN, HEAD, ANNA, BORIS, VERA, CARL, NEW_HEAD].map((id) => ({
            id,
            login: id.slice(0, 4),
        })),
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
        new FakeEmployeeQuery(users, profiles, departmentsRepo, roles),
        roles,
        audit,
        fakeClock,
    );

    const updateDepartment = new UpdateDepartmentUseCase(
        departmentsRepo,
        users,
        new FakeEmployeeQuery(users, profiles, departmentsRepo, roles),
        transactions,
    );
    const dismiss = new DismissEmployeeUseCase(
        users,
        new FakeSessions(),
        guard,
        new FakeEmployeeQuery(users, profiles, departmentsRepo, roles),
        new FakePasswordResetRequests(),
        fakeClock,
        departmentsRepo,
    );

    const restore = new RestoreEmployeeUseCase(
        users,
        new FakeEmployeeQuery(users, profiles, departmentsRepo, roles),
        transactions,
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
                searchPeopleTasks: new SearchPeopleTasksUseCase(
                    {
                        resolve: () => Promise.resolve({ memberIds: [], unknownDepartmentIds: [] }),
                    },
                    new ListTasksUseCase(
                        taskRepository,
                        new InMemoryAttachmentRepository(),
                        directory,
                        policy,
                    ),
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
        for (const id of [HEAD, ANNA, BORIS, VERA, CARL, NEW_HEAD]) addUser(id);
        for (const id of ['sales', 'sales-east', 'support']) {
            await departmentsRepo.save(
                Department.restore({
                    id,
                    name: DepartmentName.of(id),
                    parentId: PARENT.get(id),
                }),
            );
        }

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
            [CARL, 'Задача Карла'],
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
    describe('scope subordinates', () => {
        let roleId: string;

        it('shows the tasks of the own and the nested department to the head, without a new token', async () => {
            const role = await createRole.execute(ADMIN, {
                name: 'Начальник',
                description: 'Видит задачи подчинённых',
                grants: [{ permission: 'tasks.read', scope: 'subordinates' }],
            });
            roleId = role.id;
            await replaceRoles.execute(ADMIN, HEAD, [roleId]);
            // Before the head is set the role gives nothing beyond the own tasks.
            expect(await listTitles(HEAD)).toEqual(['Задача руководителя']);

            await updateDepartment.execute('sales', { headUserId: HEAD });

            const expected = [
                'Задача Анны',
                'Задача Бориса',
                'Задача Карла',
                'Задача руководителя',
            ];
            expect(await listTitles(HEAD)).toEqual(expected);
            expect(await agentTitles(HEAD)).toEqual(expected);
            expect(await listTitles(ANNA)).toEqual(['Задача Анны']);
        });

        it('stops showing them after the head of the department is replaced', async () => {
            await updateDepartment.execute('sales', { headUserId: NEW_HEAD });

            expect(await listTitles(HEAD)).toEqual(['Задача руководителя']);
            expect(await agentTitles(HEAD)).toEqual(['Задача руководителя']);
        });

        it('stops showing them once the head is dismissed', async () => {
            await updateDepartment.execute('sales', { headUserId: HEAD });
            expect(await listTitles(HEAD)).toContain('Задача Анны');

            await dismiss.execute(HEAD);

            expect(departmentsRepo.byId.get('sales')?.headUserId).toBeUndefined();
            expect(await agentTitles(HEAD)).toEqual([]);
            const dismissed = await fetch(`${base}/tasks?limit=50&page=0`, {
                headers: bearer(HEAD),
            });
            expect(dismissed.status).toBe(200);
            const dismissedBody = (await dismissed.json()) as { items: { title: string }[] };
            expect(dismissedBody.items).toEqual([]);

            await restore.execute(HEAD);

            expect(await listTitles(HEAD)).toEqual(['Задача руководителя']);
            expect(await agentTitles(HEAD)).toEqual(['Задача руководителя']);
        });
    });
});
