import { FindOwnedFilesUseCase } from '../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../files/application/open-file-for-processing.use-case';
import { Global, Module, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InMemoryObjectStorage } from '../files/application/test-doubles';
import { ObjectStoragePort } from '../files/domain/ports/object-storage.port';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { InMemoryTransactionRunner } from '../../database/postgres/testing/in-memory-transaction-runner';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../shared/ddd';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { OutboxStorePort } from '../../shared/outbox/application/outbox-store.port';
import { OutboxWakeUpPort } from '../../shared/outbox/application/outbox-wake-up.port';
import { OutboxDomainEventPublisher } from '../../shared/outbox/infrastructure/outbox-domain-event-publisher';
import {
    FakeOutboxClock,
    InMemoryOutboxStore,
} from '../../shared/outbox/testing/in-memory-outbox-store';
import { RequestContextMiddleware } from '../../shared/context/request-context.middleware';
import { HttpExceptionFilter } from '../../shared/http/http-exception.filter';
import { OwnerScope } from '../auth/domain/access/owner-scope';
import { ACCESS_SCOPE_RESOLVER } from '../auth/auth.tokens';
import { ListDepartmentMembersUseCase } from '../auth/application/list-department-members.use-case';
import { AuthModule } from '../auth/auth.module';
import { AccessTokenService } from '../auth/domain/ports/access-token-service.port';
import { JwtAccessTokenService } from '../auth/infrastructure/jwt-access-token.service';
import { JwtAuthGuard } from '../auth/interface/http/jwt-auth.guard';
import { registerAuthErrorStatuses } from '../auth/interface/auth-error-status';
import { GetFileUseCase } from '../files/application/get-file.use-case';
import { StoreGeneratedFileUseCase } from '../files/application/store-generated-file.use-case';
import { FilesModule } from '../files/files.module';
import {
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryTaskRepository,
} from './application/test-doubles';
import { TaskAttachmentRepository } from './domain/ports/task-attachment-repository.port';
import { TaskRepository } from './domain/ports/task-repository.port';
import { UserDirectory } from './domain/ports/user-directory.port';
import { ObjectStorageFileStorage } from './infrastructure/object-storage-file-storage';
import { FileStorage } from './domain/ports/file-storage.port';
import { TASK_CREATED_EVENT_TYPE } from './contracts/task-created.event';
import { TasksModule } from './tasks.module';

const ANNA = '0b9a7c2e-1d3f-4a5b-8c6d-7e8f90a1b2c3';
const BORIS = '5d2f6c1a-9b8e-4c7d-a1f0-3e4b5c6d7e8f';
const VERA = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const GLEB = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';
const SECRET = 's'.repeat(40);

const fakeLogger = {
    setContext: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

const transactions = new InMemoryTransactionRunner();
const outbox = new InMemoryOutboxStore(new FakeOutboxClock(new Date()));

/** Stands in for the real pool module: no database is needed to exercise the wiring. */
@Module({
    providers: [{ provide: TransactionRunnerPort, useValue: transactions }],
    exports: [TransactionRunnerPort],
})
class NoDatabaseModule {}

/** What the global OutboxModule provides, writing into an in-memory store without a relay. */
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

/** What the global LoggerModule provides: the draft use cases log through PinoLogger. */
@Global()
@Module({
    providers: [{ provide: PinoLogger, useValue: fakeLogger }],
    exports: [PinoLogger],
})
class LoggerStubModule {}

/** Stands in for FilesModule (object storage, queues): the flow does not issue documents. */
@Module({
    providers: [
        // Task attachments go to object storage; in memory here.
        { provide: ObjectStoragePort, useValue: new InMemoryObjectStorage() },
        {
            provide: StoreGeneratedFileUseCase,
            useValue: { execute: () => Promise.reject(new Error('not used in this flow')) },
        },
        {
            provide: GetFileUseCase,
            useValue: { execute: () => Promise.reject(new Error('not used in this flow')) },
        },
        {
            provide: FindOwnedFilesUseCase,
            useValue: { execute: () => Promise.resolve([]) },
        },
        {
            provide: OpenFileForProcessingUseCase,
            useValue: { execute: () => Promise.resolve(null) },
        },
    ],
    exports: [
        ObjectStoragePort,
        StoreGeneratedFileUseCase,
        GetFileUseCase,
        FindOwnedFilesUseCase,
        OpenFileForProcessingUseCase,
    ],
})
class NoFilesModule {}

/** What AuthModule provides to the rest of the app: the global guard and its token service. */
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
        // Everyone holds the starting employee rights: only their own tasks (own scope).
        {
            provide: ACCESS_SCOPE_RESOLVER,
            useValue: { resolve: (userId: string) => Promise.resolve(OwnerScope.of([userId])) },
        },
        {
            provide: ListDepartmentMembersUseCase,
            useValue: {
                execute: () => Promise.resolve({ memberIds: [], unknownDepartmentIds: [] }),
            },
        },
    ],
    exports: [AccessTokenService, ACCESS_SCOPE_RESOLVER, ListDepartmentMembersUseCase],
})
class AuthStubModule {}

describe('tasks flow (TasksModule wired end to end)', () => {
    let app: INestApplication;
    let base: string;
    let tokens: JwtAccessTokenService;
    const attachments = new InMemoryAttachmentRepository();

    const bearer = (userId: string): Record<string, string> => {
        const { token } = tokens.sign({ sub: userId, sid: 's1', mcp: false });
        return { authorization: `Bearer ${token}` };
    };

    beforeAll(async () => {
        registerAuthErrorStatuses();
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
                            // The tasks agent model is built at wiring time; no request is sent.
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
            .useValue(new InMemoryTaskRepository())
            .overrideProvider(TaskAttachmentRepository)
            .useValue(attachments)
            .overrideProvider(UserDirectory)
            .useValue(
                new FakeUserDirectory([
                    { id: ANNA, login: 'anna' },
                    { id: BORIS, login: 'boris' },
                    { id: VERA, login: 'vera' },
                    { id: GLEB, login: 'gleb' },
                ]),
            )
            .compile();
        app = moduleRef.createNestApplication();
        const context = new RequestContextMiddleware();
        app.use(context.use.bind(context));
        await app.listen(0);
        base = (await app.getUrl()).replace('[::1]', 'localhost');
    });

    afterAll(async () => {
        await app.close();
    });

    interface Ref {
        id: string;
        login: string | null;
    }
    interface TaskBody {
        id: string;
        title: string;
        status: string;
        completedAt: string | null;
        assignee: Ref | null;
        watchers: Ref[];
        total: number;
        items: { id: string }[];
        attachments: unknown[];
    }

    const json = async (
        method: string,
        path: string,
        userId: string,
        body?: unknown,
    ): Promise<{ status: number; body: TaskBody }> => {
        const response = await fetch(`${base}${path}`, {
            method,
            headers: { ...bearer(userId), 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        return {
            status: response.status,
            body: (text === '' ? null : JSON.parse(text)) as TaskBody,
        };
    };

    it('rejects every route without a token', async () => {
        for (const [method, path] of [
            ['GET', '/tasks'],
            ['POST', '/tasks'],
            ['GET', `/tasks/${ANNA}`],
            ['PATCH', `/tasks/${ANNA}`],
            ['DELETE', `/tasks/${ANNA}`],
            ['POST', `/tasks/${ANNA}/attachments`],
            ['GET', `/tasks/${ANNA}/attachments/${BORIS}`],
            ['DELETE', `/tasks/${ANNA}/attachments/${BORIS}`],
        ] as const) {
            const response = await fetch(`${base}${path}`, { method });
            expect(response.status, `${method} ${path}`).toBe(401);
        }
    });

    it('creates, attaches, downloads, completes and finds a task', async () => {
        const created = await json('POST', '/tasks', ANNA, {
            title: 'Подготовить КП',
            assigneeId: BORIS,
            watcherIds: [VERA],
            deadline: '2030-01-01T00:00:00Z',
        });
        expect(created.status).toBe(201);
        const taskId = created.body.id;
        expect(created.body.assignee).toEqual({ id: BORIS, login: 'boris', fullName: 'boris' });
        expect(created.body.watchers).toEqual([{ id: VERA, login: 'vera', fullName: 'vera' }]);
        const recorded = [...outbox.events.values()].filter(
            (event) => event.aggregateId === taskId,
        );
        expect(recorded).toMatchObject([
            {
                eventType: TASK_CREATED_EVENT_TYPE,
                payload: { title: 'Подготовить КП', creatorId: ANNA, assigneeId: BORIS },
            },
        ]);

        const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 10, 13, 0]);
        const form = new FormData();
        form.append('file', new Blob([bytes], { type: 'application/pdf' }), 'Прайс 2026.pdf');
        const uploaded = await fetch(`${base}/tasks/${taskId}/attachments`, {
            method: 'POST',
            headers: bearer(BORIS),
            body: form,
        });
        expect(uploaded.status).toBe(201);
        const attachment = (await uploaded.json()) as { id: string; sizeBytes: number };
        expect(attachment.sizeBytes).toBe(bytes.length);

        const got = await json('GET', `/tasks/${taskId}`, VERA);
        expect(got.status).toBe(200);
        expect(got.body.title).toBe('Подготовить КП');
        expect(got.body.attachments).toEqual([
            expect.objectContaining({
                id: attachment.id,
                taskId,
                originalName: 'Прайс 2026.pdf',
                sizeBytes: bytes.length,
                contentType: 'application/pdf',
                uploadedBy: BORIS,
            }),
        ]);

        const downloaded = await fetch(`${base}/tasks/${taskId}/attachments/${attachment.id}`, {
            headers: bearer(VERA),
        });
        expect(downloaded.status).toBe(200);
        expect(downloaded.headers.get('content-disposition')).toContain('attachment');
        expect(Buffer.from(await downloaded.arrayBuffer()).equals(bytes)).toBe(true);

        const updated = await json('PATCH', `/tasks/${taskId}`, BORIS, { status: 'done' });
        expect(updated.status).toBe(200);
        expect(updated.body.status).toBe('done');
        expect(updated.body.completedAt).not.toBeNull();

        const found = await json(
            'GET',
            `/tasks?status=done&assigneeId=${BORIS}&watcherId=${VERA}&creatorId=${ANNA}&search=кп&overdue=false`,
            ANNA,
        );
        expect(found.status).toBe(200);
        expect(found.body.total).toBe(1);
        expect(found.body.items[0].id).toBe(taskId);

        const notDone = await json('GET', '/tasks?status=todo', ANNA);
        expect(notDone.body.items.map((t) => t.id)).not.toContain(taskId);
    });

    it('hides a foreign task (404) and refuses a watcher to change it (403)', async () => {
        const created = await json('POST', '/tasks', ANNA, {
            title: 'Закрытая',
            assigneeId: BORIS,
            watcherIds: [VERA],
        });
        const taskId = created.body.id;

        expect((await json('GET', `/tasks/${taskId}`, GLEB)).status).toBe(404);
        expect((await json('PATCH', `/tasks/${taskId}`, GLEB, { status: 'done' })).status).toBe(
            404,
        );
        expect((await json('DELETE', `/tasks/${taskId}`, GLEB)).status).toBe(404);

        expect((await json('GET', `/tasks/${taskId}`, VERA)).status).toBe(200);
        expect((await json('PATCH', `/tasks/${taskId}`, VERA, { status: 'done' })).status).toBe(
            403,
        );
        expect((await json('DELETE', `/tasks/${taskId}`, VERA)).status).toBe(403);
        expect((await json('GET', `/tasks/${taskId}`, ANNA)).status).toBe(200);
    });

    it('answers 404, 422 and 413 through the registered error statuses', async () => {
        expect((await json('GET', `/tasks/${ANNA}`, ANNA)).status).toBe(404);
        const noUser = await json('POST', '/tasks', ANNA, {
            title: 'x',
            assigneeId: '9f9f9f9f-9f9f-4f9f-8f9f-9f9f9f9f9f9f',
        });
        expect(noUser.status).toBe(422);

        const created = await json('POST', '/tasks', ANNA, { title: 'Большой файл' });
        const form = new FormData();
        form.append('file', new Blob([Buffer.alloc(20 * 1024 * 1024 + 10)]), 'big.bin');
        const tooBig = await fetch(`${base}/tasks/${created.body.id}/attachments`, {
            method: 'POST',
            headers: bearer(ANNA),
            body: form,
        });
        expect(tooBig.status).toBe(413);
    });

    it('documents every task endpoint in the OpenAPI document', () => {
        const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
        const operations = Object.entries(document.paths).flatMap(([path, item]) =>
            ['get', 'post', 'patch', 'delete']
                .filter((method) => method in item)
                .map((method) => `${method.toUpperCase()} ${path}`),
        );
        expect(operations).toEqual(
            expect.arrayContaining([
                'POST /tasks',
                'GET /tasks',
                'GET /tasks/{id}',
                'PATCH /tasks/{id}',
                'DELETE /tasks/{id}',
                'POST /tasks/{id}/attachments',
                'GET /tasks/{id}/attachments/{attachmentId}',
                'DELETE /tasks/{id}/attachments/{attachmentId}',
            ]),
        );
    });

    it('keeps attachments in object storage', () => {
        expect(app.get(FileStorage)).toBeInstanceOf(ObjectStorageFileStorage);
    });
});
