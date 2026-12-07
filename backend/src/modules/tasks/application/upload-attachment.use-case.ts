import { Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import type { Actor } from '../domain/actor';
import { Clock } from '../domain/ports/clock.port';
import { FileStorage } from '../domain/ports/file-storage.port';
import { TaskAccessPolicy } from '../domain/ports/task-access-policy.port';
import { TaskAttachmentRepository } from '../domain/ports/task-attachment-repository.port';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { TasksSettings } from '../domain/ports/tasks-settings.port';
import { loadAccessibleTask } from './load-accessible-task';
import { storeAttachment } from './store-attachment';
import { toAttachmentView, type AttachmentView } from './attachment-view';

export interface UploadedFile {
    name: string;
    contentType: string;
    stream: Readable;
}

@Injectable()
export class UploadAttachmentUseCase {
    constructor(
        private readonly tasks: TaskRepository,
        private readonly attachments: TaskAttachmentRepository,
        private readonly storage: FileStorage,
        private readonly settings: TasksSettings,
        private readonly policy: TaskAccessPolicy,
        private readonly clock: Clock,
    ) {}

    async execute(actor: Actor, taskId: string, file: UploadedFile): Promise<AttachmentView> {
        await loadAccessibleTask(this.tasks, this.policy, actor, taskId, 'update');
        const attachment = await storeAttachment(
            {
                attachments: this.attachments,
                storage: this.storage,
                settings: this.settings,
                clock: this.clock,
            },
            {
                taskId,
                name: file.name,
                contentType: file.contentType,
                stream: file.stream,
                uploadedBy: actor.userId,
            },
        );
        return toAttachmentView(attachment);
    }
}
