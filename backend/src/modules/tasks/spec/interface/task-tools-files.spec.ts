import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { silentLogger } from '../../../files/application/test-doubles';
import { AttachChatFilesUseCase } from '../../application/attach-chat-files.use-case';
import { CreateTaskUseCase } from '../../application/create-task.use-case';
import { CreateTasksFromDraftUseCase } from '../../application/create-tasks-from-draft.use-case';
import { ListTasksUseCase } from '../../application/list-tasks.use-case';
import { ProposeTasksUseCase } from '../../application/propose-tasks.use-case';
import { SearchPeopleTasksUseCase } from '../../application/search-people-tasks.use-case';
import type { TasksReportDocument } from '../../application/tasks-report-document';
import {
    FakeAccessPolicy,
    FakeDepartmentMembers,
    FakeMeetingRecordings,
    FakeTasksSettings,
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryFileStorage,
    InMemoryTaskBatchDraftRepository,
    InMemoryTaskRepository,
    RecordingEventPublisher,
    SnapshotTransactionRunner,
    fakeClock,
} from '../../application/test-doubles';
import { UpdateTaskUseCase } from '../../application/update-task.use-case';
import { Actor } from '../../domain/actor';
import { createTaskTools, type TaskTools } from '../../interface/agent/task-tools';
import { FakeChatFiles, type FakeChatFile } from '../support/fake-chat-files';

const MAX_FILES = 2;

const file = (id: string, name: string, over: Partial<FakeChatFile> = {}): FakeChatFile => ({
    fileId: id,
    name,
    ownerId: 'me',
    mediaType: 'text/plain',
    sizeBytes: 5,
    status: 'active',
    content: 'hello',
    ...over,
});

let tasks: InMemoryTaskRepository;
let policy: FakeAccessPolicy;
let attachments: InMemoryAttachmentRepository;
let chatFiles: FakeChatFiles;
let tools: TaskTools;
let createTask: CreateTaskUseCase;

function build(): TaskTools {
    const drafts = new InMemoryTaskBatchDraftRepository();
    const directory = new FakeUserDirectory([{ id: 'me', login: 'me' }]);
    const transactions = new SnapshotTransactionRunner([tasks, drafts]);
    const events = new RecordingEventPublisher(transactions);
    attachments = new InMemoryAttachmentRepository();
    createTask = new CreateTaskUseCase(tasks, directory, fakeClock, transactions, events, policy);
    const attach = new AttachChatFilesUseCase(
        tasks,
        attachments,
        new InMemoryFileStorage(),
        new FakeTasksSettings(),
        policy,
        fakeClock,
        chatFiles,
    );
    return createTaskTools(
        {
            proposeTasks: new ProposeTasksUseCase(
                drafts,
                directory,
                new FakeMeetingRecordings([]),
                fakeClock,
                transactions,
                chatFiles,
            ),
            createTasksFromDraft: new CreateTasksFromDraftUseCase(
                drafts,
                createTask,
                directory,
                { issue: vi.fn() } as unknown as TasksReportDocument,
                silentLogger(),
                attach,
            ),
            searchPeopleTasks: new SearchPeopleTasksUseCase(
                new FakeDepartmentMembers(new Map()),
                new ListTasksUseCase(tasks, attachments, directory, policy),
                policy,
            ),
            updateTask: new UpdateTaskUseCase(tasks, attachments, directory, policy, fakeClock),
            users: directory,
            attachChatFiles: attach,
            maxFilesPerTask: MAX_FILES,
        },
        AgentRunContext.create({ userId: 'me', threadId: 'thread-1' }),
    );
}

async function call(
    tool: { invoke(input: never): Promise<unknown> },
    input: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    return JSON.parse((await tool.invoke(input as never)) as string) as Record<string, unknown>;
}

beforeEach(() => {
    tasks = new InMemoryTaskRepository();
    policy = new FakeAccessPolicy();
    chatFiles = new FakeChatFiles([
        file('f-1', 'smeta.txt'),
        file('f-2', 'brief.txt'),
        file('f-old', 'old.txt', { status: 'expired' }),
        file('f-alien', 'alien.txt', { ownerId: 'other' }),
        file('f-3', 'third.txt'),
    ]);
    tools = build();
});

describe('propose_tasks: fileIds', () => {
    it('describes fileIds and shows the file names in the card', async () => {
        const proposed = await call(tools.proposeTasks, {
            items: [{ title: 'Сверить смету', fileIds: ['f-1', 'f-2'] }],
        });

        expect(proposed.proposed).toBe(true);
        const [card] = proposed.cards as { files: string[] }[];
        expect(card.files).toEqual(['smeta.txt', 'brief.txt']);
        const schema = JSON.stringify(
            (await import('zod')).toJSONSchema(tools.proposeTasks.schema as never),
        );
        expect(schema).toContain('fileIds');
        expect(schema).toContain('[Вложения]');
    });

    it('gives an empty files list when no files were passed', async () => {
        const proposed = await call(tools.proposeTasks, { items: [{ title: 'Без файлов' }] });

        expect((proposed.cards as { files: string[] }[])[0].files).toEqual([]);
    });

    it('rejects another user file with "файл не найден"', async () => {
        const proposed = await call(tools.proposeTasks, {
            items: [{ title: 'Чужой', fileIds: ['f-alien'] }],
        });

        expect(proposed.proposed).toBe(false);
        expect(proposed.error).toContain('файл не найден');
    });

    it('rejects an expired file with a readable reason', async () => {
        const proposed = await call(tools.proposeTasks, {
            items: [{ title: 'Старый', fileIds: ['f-old'] }],
        });

        expect(proposed.proposed).toBe(false);
        expect(String(proposed.error)).toContain('истёк');
    });
});

describe('create_tasks: attachments', () => {
    it('lists attached and failed files per created task', async () => {
        const proposed = await call(tools.proposeTasks, {
            items: [{ title: 'Сверить смету', fileIds: ['f-1', 'f-2'] }],
        });
        chatFiles.files.splice(
            chatFiles.files.findIndex((f) => f.fileId === 'f-2'),
            1,
            file('f-2', 'brief.txt', { status: 'expired' }),
        );

        const created = await call(tools.createTasks, { draftId: proposed.draftId });

        expect(created.created).toBe(true);
        const [task] = created.tasks as Record<string, unknown>[];
        expect(task.status).toBe('created');
        expect(task.attachments).toEqual([
            { name: 'smeta.txt', status: 'attached' },
            { name: 'brief.txt', status: 'failed', reason: 'срок хранения истёк' },
        ]);
    });

    it('gives an empty attachments list for a task without files', async () => {
        const proposed = await call(tools.proposeTasks, { items: [{ title: 'Без файлов' }] });

        const created = await call(tools.createTasks, { draftId: proposed.draftId });

        expect((created.tasks as { attachments: unknown[] }[])[0].attachments).toEqual([]);
    });
});

describe('attach_files_to_task', () => {
    async function seedTask(): Promise<string> {
        return (await createTask.execute(Actor.of('me'), { title: 'Существующая' })).id;
    }

    it('attaches the files and answers with outcomes', async () => {
        const taskId = await seedTask();

        const answer = await call(tools.attachFilesToTask, { taskId, fileIds: ['f-1'] });

        expect(answer.error).toBeUndefined();
        expect(answer.attached).toEqual([
            { fileId: 'f-1', name: 'smeta.txt', status: 'attached', reason: null },
        ]);
    });

    it('reports a failed file inside attached, not as a tool error', async () => {
        const taskId = await seedTask();

        const answer = await call(tools.attachFilesToTask, {
            taskId,
            fileIds: ['f-alien', 'f-old'],
        });

        expect(answer.error).toBeUndefined();
        expect(
            (answer.attached as { status: string; reason: string }[]).map((o) => o.reason),
        ).toEqual(['файл не найден', 'срок хранения истёк']);
    });

    it('answers with the update_task explanation when the user has no rights', async () => {
        const taskId = await seedTask();
        policy.updatable = false;

        const answer = await call(tools.attachFilesToTask, { taskId, fileIds: ['f-1'] });

        expect(answer).toEqual({ error: 'Действие недоступно: у пользователя нет прав на это' });
    });

    it('answers "не найдена" for an unknown task', async () => {
        const answer = await call(tools.attachFilesToTask, {
            taskId: '5b9c1a52-3f0e-4a57-9d3a-0c2f4b7e1aff',
            fileIds: ['f-1'],
        });

        expect(answer).toEqual({ error: 'Задача не найдена или недоступна пользователю' });
    });

    it('has a strict schema: at most maxFilesPerTask ids, at least one, no extra keys', () => {
        const schema = tools.attachFilesToTask.schema as {
            safeParse(v: unknown): { success: boolean };
        };

        expect(schema.safeParse({ taskId: 't', fileIds: ['a', 'b'] }).success).toBe(true);
        expect(schema.safeParse({ taskId: 't', fileIds: ['a', 'b', 'c'] }).success).toBe(false);
        expect(schema.safeParse({ taskId: 't', fileIds: [] }).success).toBe(false);
        expect(schema.safeParse({ taskId: 't', fileIds: ['a'], userId: 'x' }).success).toBe(false);
    });
});
