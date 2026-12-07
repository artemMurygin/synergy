import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { AttachmentLimitReachedError, TaskNotFoundError } from '../domain/errors';
import { FileName } from '../domain/file-name';
import type { Clock } from '../domain/ports/clock.port';
import type { FileStorage } from '../domain/ports/file-storage.port';
import type {
    InsertWithinLimitResult,
    TaskAttachmentRepository,
} from '../domain/ports/task-attachment-repository.port';
import type { TasksSettings } from '../domain/ports/tasks-settings.port';
import { TaskAttachment } from '../domain/task-attachment';

export interface StoreAttachmentDeps {
    attachments: TaskAttachmentRepository;
    storage: FileStorage;
    settings: TasksSettings;
    clock: Clock;
}

export interface StoreAttachmentInput {
    taskId: string;
    name: string;
    contentType: string;
    stream: Readable;
    uploadedBy: string;
}

const logger = new Logger('storeAttachment');

/**
 * Сохраняет файл во вложение задачи: лимит числа, запись в хранилище с лимитом размера,
 * вставка. Бросает `AttachmentLimitReachedError`, `AttachmentTooLargeError`, `TaskNotFoundError`.
 * Права на задачу не проверяет.
 */
export async function storeAttachment(
    deps: StoreAttachmentDeps,
    input: StoreAttachmentInput,
): Promise<TaskAttachment> {
    const { attachments, storage, settings, clock } = deps;
    const originalName = FileName.of(input.name);
    const count = await attachments.countByTask(input.taskId);
    if (count >= settings.maxFilesPerTask) {
        throw new AttachmentLimitReachedError(settings.maxFilesPerTask);
    }

    const saved = await storage.save(input.stream, {
        maxBytes: settings.maxFileSizeBytes,
        contentType: input.contentType,
    });
    const attachment = TaskAttachment.create({
        id: randomUUID(),
        taskId: input.taskId,
        originalName,
        storageKey: saved.storageKey,
        sizeBytes: saved.sizeBytes,
        contentType: input.contentType,
        uploadedBy: input.uploadedBy,
        createdAt: clock.now(),
    });
    let outcome: InsertWithinLimitResult;
    try {
        outcome = await attachments.insertWithinLimit(attachment, settings.maxFilesPerTask);
    } catch (error) {
        await compensate(storage, saved.storageKey);
        throw error;
    }
    if (outcome !== 'inserted') {
        await compensate(storage, saved.storageKey);
        if (outcome === 'task-missing') throw new TaskNotFoundError(input.taskId);
        throw new AttachmentLimitReachedError(settings.maxFilesPerTask);
    }
    return attachment;
}

async function compensate(storage: FileStorage, storageKey: string): Promise<void> {
    try {
        await storage.delete(storageKey);
    } catch (error) {
        logger.error(`Orphan file ${storageKey} left after a failed upload: ${String(error)}`);
    }
}
