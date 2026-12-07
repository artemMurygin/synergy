import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { AttachmentLimitReachedError, AttachmentTooLargeError } from '../../domain/errors';
import { storeAttachment } from '../../application/store-attachment';
import {
    FakeTasksSettings,
    InMemoryAttachmentRepository,
    InMemoryFileStorage,
    NOW,
    fakeClock,
} from '../../application/test-doubles';

const setup = (): {
    attachments: InMemoryAttachmentRepository;
    storage: InMemoryFileStorage;
    settings: FakeTasksSettings;
    run: (content?: string) => ReturnType<typeof storeAttachment>;
} => {
    const attachments = new InMemoryAttachmentRepository();
    const storage = new InMemoryFileStorage();
    const settings = new FakeTasksSettings();
    const run = (content = 'hello'): ReturnType<typeof storeAttachment> =>
        storeAttachment(
            { attachments, storage, settings, clock: fakeClock },
            {
                taskId: 't1',
                name: 'a.txt',
                contentType: 'text/plain',
                stream: Readable.from([Buffer.from(content)]),
                uploadedBy: 'me',
            },
        );
    return { attachments, storage, settings, run };
};

describe('storeAttachment', () => {
    it('сохраняет файл и вставляет вложение', async () => {
        const { attachments, storage, run } = setup();
        const result = await run();
        expect(result.taskId).toBe('t1');
        expect(result.uploadedBy).toBe('me');
        expect(result.sizeBytes).toBe(5);
        expect(result.createdAt).toEqual(NOW);
        expect(attachments.byId.get(result.id)).toBe(result);
        expect(storage.files.size).toBe(1);
    });

    it('передаёт maxBytes в хранилище и бросает AttachmentTooLargeError', async () => {
        const { attachments, storage, run } = setup();
        await expect(run('x'.repeat(2000))).rejects.toBeInstanceOf(AttachmentTooLargeError);
        expect(storage.save.mock.calls[0]?.[1]).toMatchObject({ maxBytes: 1024 });
        expect(attachments.byId.size).toBe(0);
    });

    it('бросает AttachmentLimitReachedError до записи в хранилище', async () => {
        const { storage, run } = setup();
        await run();
        await run();
        await expect(run()).rejects.toBeInstanceOf(AttachmentLimitReachedError);
        expect(storage.save).toHaveBeenCalledTimes(2);
    });

    it('удаляет файл из хранилища, если вставка отклонена', async () => {
        const { attachments, storage, run } = setup();
        attachments.insertWithinLimit.mockResolvedValueOnce('limit-reached');
        await expect(run()).rejects.toBeInstanceOf(AttachmentLimitReachedError);
        expect(storage.files.size).toBe(0);
    });
});
