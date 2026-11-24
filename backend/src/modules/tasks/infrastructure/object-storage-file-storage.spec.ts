import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryObjectStorage } from '../../files/application/test-doubles';
import { AttachmentTooLargeError } from '../domain/errors';
import { ObjectStorageFileStorage } from './object-storage-file-storage';

async function readAll(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
    return Buffer.concat(chunks);
}

describe('ObjectStorageFileStorage', () => {
    let objects: InMemoryObjectStorage;
    let storage: ObjectStorageFileStorage;

    beforeEach(() => {
        objects = new InMemoryObjectStorage();
        storage = new ObjectStorageFileStorage(objects);
    });

    it('stores the content under the task-attachments prefix and returns a bare UUID key', async () => {
        const saved = await storage.save(Readable.from([Buffer.from('hello')]), {
            maxBytes: 10,
            contentType: 'text/plain',
        });

        expect(saved.sizeBytes).toBe(5);
        expect(saved.storageKey).toMatch(/^[0-9a-f-]{36}$/);
        const object = objects.objects.get(`task-attachments/${saved.storageKey}`);
        expect(object?.content.toString()).toBe('hello');
        expect(object?.contentType).toBe('text/plain');
    });

    it('falls back to application/octet-stream without a content type', async () => {
        const saved = await storage.save(Readable.from([Buffer.from('x')]), { maxBytes: 10 });

        expect(objects.objects.get(`task-attachments/${saved.storageKey}`)?.contentType).toBe(
            'application/octet-stream',
        );
    });

    it('maps the size limit to AttachmentTooLargeError and leaves no object', async () => {
        await expect(
            storage.save(Readable.from([Buffer.alloc(11)]), { maxBytes: 10 }),
        ).rejects.toBeInstanceOf(AttachmentTooLargeError);
        expect(objects.objects.size).toBe(0);
    });

    it('opens and deletes the stored content', async () => {
        const { storageKey } = await storage.save(Readable.from([Buffer.from('data')]), {
            maxBytes: 10,
        });

        const stream = await storage.open(storageKey);
        if (stream === null) throw new Error('expected the stored content');
        expect((await readAll(stream)).toString()).toBe('data');

        await storage.delete(storageKey);
        expect(await storage.open(storageKey)).toBeNull();
        await expect(storage.delete(storageKey)).resolves.toBeUndefined();
    });

    it('rejects keys that are not UUIDs', async () => {
        await expect(storage.open('../etc/passwd')).rejects.toThrow('Invalid storage key');
    });
});
