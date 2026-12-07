import { Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../domain/actor';
import { AttachOutcome } from '../domain/attach-outcome';
import { AttachmentLimitReachedError, AttachmentTooLargeError } from '../domain/errors';
import { ChatFilesPort } from '../domain/ports/chat-files.port';
import { Clock } from '../domain/ports/clock.port';
import { FileStorage } from '../domain/ports/file-storage.port';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskAttachmentRepository } from '../domain/ports/task-attachment-repository.port';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { TasksSettings } from '../domain/ports/tasks-settings.port';
import { loadAccessibleTask } from './load-accessible-task';
import { storeAttachment } from './store-attachment';

export interface AttachChatFilesOptions {
    /** true: доступ к задаче уже проверен вызывающим (часть подтверждённого создания). */
    accessChecked: boolean;
}

const BYTES_IN_MB = 1024 * 1024;

/** Копирует файлы чата пользователя во вложения задачи; сбой файла не останавливает остальные. */
@Injectable()
export class AttachChatFilesUseCase {
    private readonly logger = new Logger(AttachChatFilesUseCase.name);

    constructor(
        private readonly tasks: TaskRepository,
        private readonly attachments: TaskAttachmentRepository,
        private readonly storage: FileStorage,
        private readonly settings: TasksSettings,
        private readonly policy: TaskAccessPolicy,
        private readonly clock: Clock,
        private readonly chatFiles: ChatFilesPort,
    ) {}

    async execute(
        actor: Actor,
        taskId: string,
        fileIds: string[],
        options: AttachChatFilesOptions,
    ): Promise<AttachOutcome[]> {
        if (!options.accessChecked) {
            await loadAccessibleTask(this.tasks, this.policy, actor, taskId, 'update');
        }
        const outcomes: AttachOutcome[] = [];
        for (const fileId of fileIds) {
            outcomes.push(await this.attachOne(actor, taskId, fileId));
        }
        const attached = outcomes.filter((o) => o.status === 'attached').length;
        this.logger.log(
            `Chat files attached: taskId=${taskId} attached=${String(attached)} failed=${String(outcomes.length - attached)}`,
        );
        return outcomes;
    }

    private async attachOne(actor: Actor, taskId: string, fileId: string): Promise<AttachOutcome> {
        const owned = await this.chatFiles.findOwned(actor.userId, [fileId]);
        const ref = owned.find((f) => f.fileId === fileId);
        if (ref === undefined) return fail(fileId, fileId, 'файл не найден');
        if (ref.status === 'expired') return fail(fileId, ref.name, EXPIRED);
        const opened = await this.chatFiles.open(fileId);
        if (opened === null) return fail(fileId, ref.name, EXPIRED);
        try {
            await storeAttachment(
                {
                    attachments: this.attachments,
                    storage: this.storage,
                    settings: this.settings,
                    clock: this.clock,
                },
                {
                    taskId,
                    name: ref.name,
                    contentType: opened.contentType,
                    stream: opened.stream,
                    uploadedBy: actor.userId,
                },
            );
            return AttachOutcome.attached({ fileId, name: ref.name });
        } catch (error) {
            opened.stream.destroy();
            if (error instanceof AttachmentTooLargeError) {
                const mb = Math.max(1, Math.round(this.settings.maxFileSizeBytes / BYTES_IN_MB));
                return fail(fileId, ref.name, `превышен размер вложения (${String(mb)} МБ)`);
            }
            if (error instanceof AttachmentLimitReachedError) {
                return fail(
                    fileId,
                    ref.name,
                    `достигнут лимит вложений задачи (${String(error.limit)})`,
                );
            }
            throw error;
        }
    }
}

const EXPIRED = 'срок хранения истёк';

const fail = (fileId: string, name: string, reason: string): AttachOutcome =>
    AttachOutcome.failed({ fileId, name, reason });
