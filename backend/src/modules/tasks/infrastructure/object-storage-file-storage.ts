import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { FileTooLargeError } from '../../files/domain/errors';
import { type ObjectStoragePort } from '../../files/domain/ports/object-storage.port';
import { AttachmentTooLargeError } from '../domain/errors';
import {
    FileStorage,
    type SaveFileOptions,
    type SavedFile,
} from '../domain/ports/file-storage.port';

/** Prefix of task attachments in the shared bucket; files of the `files` module live under `<ownerId>/`. */
export const TASK_ATTACHMENTS_PREFIX = 'task-attachments/';

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

/** Object key of an attachment; `storageKey` in the database stays a bare UUID. */
export function attachmentObjectKey(storageKey: string): string {
    if (!KEY_PATTERN.test(storageKey)) throw new Error(`Invalid storage key: ${storageKey}`);
    return `${TASK_ATTACHMENTS_PREFIX}${storageKey}`;
}

/** Task attachments in S3 (MinIO locally) through the object storage of the `files` module. */
export class ObjectStorageFileStorage extends FileStorage {
    constructor(private readonly objects: ObjectStoragePort) {
        super();
    }

    async save(stream: Readable, options: SaveFileOptions): Promise<SavedFile> {
        const storageKey = randomUUID();
        try {
            const { sizeBytes } = await this.objects.put(stream, {
                key: attachmentObjectKey(storageKey),
                contentType: options.contentType ?? DEFAULT_CONTENT_TYPE,
                maxBytes: options.maxBytes,
            });
            return { storageKey, sizeBytes };
        } catch (error) {
            if (error instanceof FileTooLargeError) {
                throw new AttachmentTooLargeError(options.maxBytes);
            }
            throw error;
        }
    }

    async open(storageKey: string): Promise<Readable | null> {
        return this.objects.get(attachmentObjectKey(storageKey));
    }

    async delete(storageKey: string): Promise<void> {
        await this.objects.delete(attachmentObjectKey(storageKey));
    }
}
