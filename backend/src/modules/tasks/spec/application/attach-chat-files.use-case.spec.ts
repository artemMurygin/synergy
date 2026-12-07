import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AttachChatFilesUseCase } from '../../application/attach-chat-files.use-case';
import {
    FakeAccessPolicy,
    FakeTasksSettings,
    InMemoryAttachmentRepository,
    InMemoryFileStorage,
    InMemoryTaskRepository,
    fakeClock,
} from '../../application/test-doubles';
import { Actor } from '../../domain/actor';
import { TaskAccessDeniedError } from '../../domain/access-denied.error';
import { TaskNotFoundError } from '../../domain/errors';
import { Task } from '../../domain/task';
import { TaskTitle } from '../../domain/task-title';
import { FakeChatFiles, type FakeChatFile } from '../support/fake-chat-files';

const me = Actor.of('me');
const MB = 1024 * 1024;

const chatFile = (id: string, overrides: Partial<FakeChatFile> = {}): FakeChatFile => ({
    fileId: id,
    name: `${id}.txt`,
    mediaType: 'text/plain',
    sizeBytes: 5,
    status: 'active',
    ownerId: 'me',
    content: 'hello',
    ...overrides,
});

let tasks: InMemoryTaskRepository;
let attachments: InMemoryAttachmentRepository;
let storage: InMemoryFileStorage;
let settings: FakeTasksSettings;
let policy: FakeAccessPolicy;
let chatFiles: FakeChatFiles;
let logInfo: MockInstance<(message: unknown) => void>;

const useCase = (): AttachChatFilesUseCase =>
    new AttachChatFilesUseCase(tasks, attachments, storage, settings, policy, fakeClock, chatFiles);

beforeEach(async () => {
    logInfo = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    tasks = new InMemoryTaskRepository();
    attachments = new InMemoryAttachmentRepository();
    storage = new InMemoryFileStorage();
    settings = new FakeTasksSettings();
    settings.maxFileSizeBytes = MB;
    policy = new FakeAccessPolicy();
    chatFiles = new FakeChatFiles();
    await tasks.save(
        Task.create({
            id: 't1',
            title: TaskTitle.of('Отчёт'),
            creatorId: 'anna',
            now: new Date('2026-01-01T00:00:00Z'),
        }),
    );
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('AttachChatFilesUseCase', () => {
    it('прикрепляет два файла по порядку fileIds', async () => {
        chatFiles.files.push(chatFile('f1'), chatFile('f2'));
        const result = await useCase().execute(me, 't1', ['f2', 'f1'], { accessChecked: false });
        expect(result.map((r) => [r.fileId, r.name, r.status, r.reason])).toEqual([
            ['f2', 'f2.txt', 'attached', null],
            ['f1', 'f1.txt', 'attached', null],
        ]);
        expect(attachments.byId.size).toBe(2);
        expect(storage.files.size).toBe(2);
        expect(chatFiles.findOwned).toHaveBeenCalledWith('me', ['f1']);
    });

    it('чужой файл: «файл не найден», остальные прикрепляются', async () => {
        chatFiles.files.push(chatFile('f1', { ownerId: 'other' }), chatFile('f2'));
        const result = await useCase().execute(me, 't1', ['f1', 'f2', 'nope'], {
            accessChecked: true,
        });
        expect(result.map((r) => [r.fileId, r.status, r.reason])).toEqual([
            ['f1', 'failed', 'файл не найден'],
            ['f2', 'attached', null],
            ['nope', 'failed', 'файл не найден'],
        ]);
        expect(chatFiles.open).toHaveBeenCalledTimes(1);
    });

    it('истёкший файл и файл без содержимого: «срок хранения истёк»', async () => {
        chatFiles.files.push(
            chatFile('f1', { status: 'expired' }),
            chatFile('f2', { missingContent: true }),
        );
        const result = await useCase().execute(me, 't1', ['f1', 'f2'], { accessChecked: true });
        expect(result.map((r) => r.reason)).toEqual(['срок хранения истёк', 'срок хранения истёк']);
        expect(attachments.byId.size).toBe(0);
    });

    it('слишком большой файл: «превышен размер вложения (N МБ)»', async () => {
        chatFiles.files.push(chatFile('f1', { content: 'x'.repeat(MB + 10) }), chatFile('f2'));
        const result = await useCase().execute(me, 't1', ['f1', 'f2'], { accessChecked: true });
        expect(result[0]).toMatchObject({
            status: 'failed',
            reason: 'превышен размер вложения (1 МБ)',
        });
        expect(result[1]?.status).toBe('attached');
    });

    it('лимит на третьем файле: «достигнут лимит вложений задачи (N)»', async () => {
        chatFiles.files.push(chatFile('f1'), chatFile('f2'), chatFile('f3'));
        const result = await useCase().execute(me, 't1', ['f1', 'f2', 'f3'], {
            accessChecked: true,
        });
        expect(result.map((r) => r.status)).toEqual(['attached', 'attached', 'failed']);
        expect(result[2]?.reason).toBe('достигнут лимит вложений задачи (2)');
    });

    it('нет прав при accessChecked: false: ошибка, файлы не копируются', async () => {
        chatFiles.files.push(chatFile('f1'));
        policy.updatable = false;
        await expect(
            useCase().execute(me, 't1', ['f1'], { accessChecked: false }),
        ).rejects.toBeInstanceOf(TaskAccessDeniedError);
        expect(chatFiles.findOwned).not.toHaveBeenCalled();
        expect(chatFiles.open).not.toHaveBeenCalled();
        expect(attachments.byId.size).toBe(0);
    });

    it('несуществующая задача при accessChecked: false: TaskNotFoundError', async () => {
        await expect(
            useCase().execute(me, 'zzz', ['f1'], { accessChecked: false }),
        ).rejects.toBeInstanceOf(TaskNotFoundError);
    });

    it('accessChecked: true не проверяет право update', async () => {
        chatFiles.files.push(chatFile('f1'));
        policy.updatable = false;
        const result = await useCase().execute(me, 't1', ['f1'], { accessChecked: true });
        expect(result[0]?.status).toBe('attached');
        expect(policy.canUpdate).not.toHaveBeenCalled();
    });

    it('логирует taskId и числа, без имён файлов', async () => {
        chatFiles.files.push(chatFile('f1', { name: 'секрет.txt' }));
        await useCase().execute(me, 't1', ['f1', 'f9'], { accessChecked: true });
        const logged = JSON.stringify(logInfo.mock.calls);
        expect(logged).toContain('t1');
        expect(logged).toContain('attached=1');
        expect(logged).toContain('failed=1');
        expect(logged).not.toContain('секрет');
    });
});
