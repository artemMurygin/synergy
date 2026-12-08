import { Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { TASKS_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { DocumentsModule } from '../../shared/documents';
import { AuthModule } from '../auth/auth.module';
import { ObjectStoragePort } from '../files/domain/ports/object-storage.port';
import { FilesModule } from '../files/files.module';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import { TASKS_AGENT_CONFIG } from './tasks.config';
import { DomainEventRegistry } from '../../shared/outbox/application/domain-event-registry';
import { AttachChatFilesUseCase } from './application/attach-chat-files.use-case';
import { CreateAttachmentDownloadLinkUseCase } from './application/create-attachment-download-link.use-case';
import { CreateTaskUseCase } from './application/create-task.use-case';
import { CreateTasksFromDraftUseCase } from './application/create-tasks-from-draft.use-case';
import { DeleteAttachmentUseCase } from './application/delete-attachment.use-case';
import { DeleteTaskUseCase } from './application/delete-task.use-case';
import { DownloadAttachmentByTokenUseCase } from './application/download-attachment-by-token.use-case';
import { DownloadAttachmentUseCase } from './application/download-attachment.use-case';
import { GetTaskUseCase } from './application/get-task.use-case';
import { ListTasksUseCase } from './application/list-tasks.use-case';
import { ProposeTasksUseCase } from './application/propose-tasks.use-case';
import { SearchPeopleTasksUseCase } from './application/search-people-tasks.use-case';
import { TasksReportDocument } from './application/tasks-report-document';
import { UpdateTaskUseCase } from './application/update-task.use-case';
import { UploadAttachmentUseCase } from './application/upload-attachment.use-case';
import { registerTaskEvents } from './contracts/register-task-events';
import { AttachmentDownloadTokenPort } from './domain/ports/attachment-download-token.port';
import { ChatFilesPort } from './domain/ports/chat-files.port';
import { Clock } from './domain/ports/clock.port';
import { DepartmentMembersPort } from './domain/ports/department-members.port';
import { FileStorage } from './domain/ports/file-storage.port';
import { GeneratedDocumentStorePort } from './domain/ports/generated-document-store.port';
import { MeetingRecordingsPort } from './domain/ports/meeting-recordings.port';
import { TaskAccessPolicy } from './domain/ports/task-access-policy.port';
import { TaskAccessScopes } from './domain/ports/task-access-scopes.port';
import { TaskAttachmentRepository } from './domain/ports/task-attachment-repository.port';
import { TaskBatchDraftRepositoryPort } from './domain/ports/task-batch-draft-repository.port';
import { TaskRepository } from './domain/ports/task-repository.port';
import { TasksSettings } from './domain/ports/tasks-settings.port';
import { UserDirectory } from './domain/ports/user-directory.port';
import { AuthTaskAccessScopes } from './infrastructure/auth-task-access-scopes';
import { ChatFiles } from './infrastructure/chat-files';
import { DepartmentMembers } from './infrastructure/department-members';
import { EnvTasksSettings } from './infrastructure/env-tasks-settings';
import { GeneratedDocumentStore } from './infrastructure/generated-document-store';
import { createAttachmentDownloadToken } from './infrastructure/jwt/attachment-download-token.service';
import { ObjectStorageFileStorage } from './infrastructure/object-storage-file-storage';
import { MeetingRecordings } from './infrastructure/meeting-recordings';
import { RoleBasedTaskAccessPolicy } from './infrastructure/role-based-task-access-policy';
import { SlonikTaskAttachmentRepository } from './infrastructure/slonik-task-attachment.repository';
import { TaskBatchDraftRepository } from './infrastructure/task-batch-draft.repository';
import { SlonikTaskRepository } from './infrastructure/slonik-task.repository';
import { SlonikUserDirectory } from './infrastructure/slonik-user-directory';
import { SystemClock } from './infrastructure/system-clock';
import {
    TASKS_AGENT_SKILLS_DIR,
    assertTaskSkillsPresent,
} from './interface/agent/tasks-agent-skills';
import { TasksAgentCapability } from './interface/agent/tasks-agent.capability';
import { TaskAttachmentsController } from './interface/http/task-attachments.controller';
import { TasksController } from './interface/http/tasks.controller';
import { registerTaskErrorStatuses } from './interface/tasks-error-status';

// Routes are protected by the global JwtAuthGuard registered in AuthModule (deny by default).
@Module({
    imports: [
        PostgresModule,
        AuthModule,
        FilesModule,
        DocumentsModule,
        MulterModule.registerAsync({
            useFactory: () => ({
                limits: { fileSize: new EnvTasksSettings().maxFileSizeBytes },
            }),
        }),
    ],
    controllers: [TasksController, TaskAttachmentsController],
    providers: [
        CreateTaskUseCase,
        GetTaskUseCase,
        ListTasksUseCase,
        SearchPeopleTasksUseCase,
        UpdateTaskUseCase,
        DeleteTaskUseCase,
        UploadAttachmentUseCase,
        DownloadAttachmentUseCase,
        CreateAttachmentDownloadLinkUseCase,
        DownloadAttachmentByTokenUseCase,
        DeleteAttachmentUseCase,
        AttachChatFilesUseCase,
        ProposeTasksUseCase,
        CreateTasksFromDraftUseCase,
        TasksReportDocument,
        EnvTasksSettings,
        { provide: TasksSettings, useExisting: EnvTasksSettings },
        { provide: TaskRepository, useClass: SlonikTaskRepository },
        { provide: TaskAttachmentRepository, useClass: SlonikTaskAttachmentRepository },
        { provide: TaskBatchDraftRepositoryPort, useClass: TaskBatchDraftRepository },
        { provide: GeneratedDocumentStorePort, useClass: GeneratedDocumentStore },
        { provide: ChatFilesPort, useClass: ChatFiles },
        { provide: MeetingRecordingsPort, useClass: MeetingRecordings },
        { provide: DepartmentMembersPort, useClass: DepartmentMembers },
        { provide: UserDirectory, useClass: SlonikUserDirectory },
        { provide: TaskAccessScopes, useClass: AuthTaskAccessScopes },
        { provide: TaskAccessPolicy, useClass: RoleBasedTaskAccessPolicy },
        { provide: Clock, useClass: SystemClock },
        {
            provide: AttachmentDownloadTokenPort,
            inject: [ConfigService, Clock],
            useFactory: (
                config: ConfigService<Env, true>,
                clock: Clock,
            ): AttachmentDownloadTokenPort =>
                createAttachmentDownloadToken(
                    config.get('FILES_DOWNLOAD_TOKEN_SECRET', { infer: true }),
                    clock,
                ),
        },
        {
            provide: FileStorage,
            inject: [ObjectStoragePort],
            useFactory: (objects: ObjectStoragePort): FileStorage =>
                new ObjectStorageFileStorage(objects),
        },
        {
            provide: TASKS_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                ProposeTasksUseCase,
                CreateTasksFromDraftUseCase,
                SearchPeopleTasksUseCase,
                UpdateTaskUseCase,
                UserDirectory,
                Clock,
                AttachChatFilesUseCase,
                TasksSettings,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                proposeTasks: ProposeTasksUseCase,
                createTasksFromDraft: CreateTasksFromDraftUseCase,
                searchPeopleTasks: SearchPeopleTasksUseCase,
                updateTask: UpdateTaskUseCase,
                users: UserDirectory,
                clock: Clock,
                attachChatFiles: AttachChatFilesUseCase,
                settings: TasksSettings,
            ): TasksAgentCapability => {
                assertTaskSkillsPresent(TASKS_AGENT_SKILLS_DIR);
                return new TasksAgentCapability(
                    {
                        proposeTasks,
                        createTasksFromDraft,
                        searchPeopleTasks,
                        updateTask,
                        users,
                        attachChatFiles,
                        maxFilesPerTask: settings.maxFilesPerTask,
                    },
                    createChatModel(config, TASKS_AGENT_CONFIG.model),
                    clock,
                    TASKS_AGENT_SKILLS_DIR,
                );
            },
        },
    ],
    exports: [TASKS_AGENT_CAPABILITY],
})
export class TasksModule implements OnModuleInit {
    constructor(private readonly events: DomainEventRegistry) {}

    onModuleInit(): void {
        registerTaskErrorStatuses();
        registerTaskEvents(this.events);
    }
}
