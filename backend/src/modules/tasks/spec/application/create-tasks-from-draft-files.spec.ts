import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { silentLogger } from '../../../files/application/test-doubles';
import { AttachChatFilesUseCase } from '../../application/attach-chat-files.use-case';
import { CreateTaskUseCase } from '../../application/create-task.use-case';
import { CreateTasksFromDraftUseCase } from '../../application/create-tasks-from-draft.use-case';
import { ProposeTasksUseCase } from '../../application/propose-tasks.use-case';
import type { TasksReportDocument } from '../../application/tasks-report-document';
import {
    FakeAccessPolicy,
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
import { Actor } from '../../domain/actor';
import { FakeChatFiles, type FakeChatFile } from '../support/fake-chat-files';

const me = Actor.of('me');

const chatFile = (id: string, overrides: Partial<FakeChatFile> = {}): FakeChatFile => ({
    fileId: id,
    name: `${id}.pdf`,
    mediaType: 'application/pdf',
    sizeBytes: 5,
    status: 'active',
    ownerId: 'me',
    content: 'hello',
    ...overrides,
});

let tasks: InMemoryTaskRepository;
let drafts: InMemoryTaskBatchDraftRepository;
let attachments: InMemoryAttachmentRepository;
let chatFiles: FakeChatFiles;
let transactions: SnapshotTransactionRunner;
let directory: FakeUserDirectory;
let propose: ProposeTasksUseCase;
let attach: AttachChatFilesUseCase;
let useCase: CreateTasksFromDraftUseCase;
let issue: ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    tasks = new InMemoryTaskRepository();
    drafts = new InMemoryTaskBatchDraftRepository();
    attachments = new InMemoryAttachmentRepository();
    chatFiles = new FakeChatFiles();
    directory = new FakeUserDirectory([{ id: 'me', login: 'me' }]);
    transactions = new SnapshotTransactionRunner([tasks, drafts]);
    const policy = new FakeAccessPolicy();
    const settings = new FakeTasksSettings();
    settings.maxFilesPerTask = 10;
    settings.maxFileSizeBytes = 1024;
    attach = new AttachChatFilesUseCase(
        tasks,
        attachments,
        new InMemoryFileStorage(),
        settings,
        policy,
        fakeClock,
        chatFiles,
    );
    propose = new ProposeTasksUseCase(
        drafts,
        directory,
        new FakeMeetingRecordings(),
        fakeClock,
        transactions,
        chatFiles,
    );
    issue = vi.fn();
    useCase = new CreateTasksFromDraftUseCase(
        drafts,
        new CreateTaskUseCase(
            tasks,
            directory,
            fakeClock,
            transactions,
            new RecordingEventPublisher(transactions),
            policy,
        ),
        directory,
        { issue } as unknown as TasksReportDocument,
        silentLogger(),
        attach,
    );
});

afterEach(() => {
    vi.restoreAllMocks();
});

async function draftOf(items: { title: string; fileIds?: string[] }[]): Promise<string> {
    const { draftId } = await propose.execute(me, { threadId: 't', items });
    return draftId;
}

describe('CreateTasksFromDraftUseCase: файлы', () => {
    it('прикрепляет файлы к созданной задаче с accessChecked: true и пишет attachments в итог', async () => {
        chatFiles.files.push(chatFile('f1'), chatFile('f2'));
        const spy = vi.spyOn(attach, 'execute');
        const draftId = await draftOf([{ title: 'A', fileIds: ['f1', 'f2'] }, { title: 'B' }]);

        const { result, tasks: views } = await useCase.execute(me, { draftId });

        const [first, second] = result.items;
        expect(first).toMatchObject({ status: 'created' });
        expect(first.status === 'created' && first.attachments).toEqual([
            { fileId: 'f1', name: 'f1.pdf', status: 'attached', reason: null },
            { fileId: 'f2', name: 'f2.pdf', status: 'attached', reason: null },
        ]);
        expect(second.status === 'created' && (second.attachments ?? [])).toEqual([]);
        expect(attachments.byId.size).toBe(2);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0]?.[3]).toEqual({ accessChecked: true });
        expect(views).toHaveLength(2);
    });

    it('сбой файла не меняет статус задачи и не отменяет остальные файлы', async () => {
        chatFiles.files.push(chatFile('f1'), chatFile('f2'));
        const draftId = await draftOf([{ title: 'A', fileIds: ['f1', 'f2'] }]);
        // файл истёк между показом карточки и подтверждением
        chatFiles.files[0] = chatFile('f1', { status: 'expired' });

        const { result } = await useCase.execute(me, { draftId });

        const item = result.items[0];
        expect(item.status).toBe('created');
        expect(item.status === 'created' && item.attachments).toEqual([
            { fileId: 'f1', name: 'f1.pdf', status: 'failed', reason: 'срок хранения истёк' },
            { fileId: 'f2', name: 'f2.pdf', status: 'attached', reason: null },
        ]);
        expect(tasks.byId.size).toBe(1);
    });

    it('исключение вложения не меняет статус задачи', async () => {
        chatFiles.files.push(chatFile('f1'));
        const draftId = await draftOf([{ title: 'A', fileIds: ['f1'] }]);
        vi.spyOn(attach, 'execute').mockRejectedValue(new Error('boom'));

        const { result } = await useCase.execute(me, { draftId });

        expect(result.items[0]?.status).toBe('created');
        expect(tasks.byId.size).toBe(1);
    });

    it('повторный вызов по уже созданному черновику файлы не копирует', async () => {
        chatFiles.files.push(chatFile('f1'));
        const draftId = await draftOf([{ title: 'A', fileIds: ['f1'] }]);
        await useCase.execute(me, { draftId });

        await expect(useCase.execute(me, { draftId })).rejects.toMatchObject({
            status: 'consumed',
        });
        expect(attachments.byId.size).toBe(1);
    });

    it('не вызывает AttachChatFilesUseCase для задачи без файлов', async () => {
        const spy = vi.spyOn(attach, 'execute');
        const draftId = await draftOf([{ title: 'A' }]);
        await useCase.execute(me, { draftId });
        expect(spy).not.toHaveBeenCalled();
    });
});
