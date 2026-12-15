import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { RemoteDocumentError } from '../../domain/errors';
import { GoogleFileKind, type ExportFormat } from '../../domain/google/google-file-kind';
import { EmployeeEmailPort } from '../../domain/ports/employee-email.port';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { WorkspaceStoragePort } from '../../domain/ports/workspace-storage.port';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { PublishFileUseCase } from '../publish-file.use-case';
import { WorkspaceFactory } from '../workspace-factory';
import { GoogleFilesUseCases } from './google-files.use-cases';
import { VerificationLedgers } from './verification-ledgers';

export interface DeliverGoogleFileInput {
    fileId: string;
    formats?: ExportFormat[];
    /** `false` — только файлы-вложения, без прав и ссылки. */
    link: boolean;
}

export interface DeliverGoogleFileResult {
    webViewLink: string | null;
    /** Имена опубликованных вложений. */
    published: string[];
    remainingIssues: string[];
    visualSkipped: boolean;
    /** Пометка для ответа пользователю, если внешний вид не проверен. */
    visualNote: string | null;
    linkUnavailableReason: string | null;
    /** Причина, по которой вложения не приложены (например, экспорт больше лимита Drive). */
    exportNote: string | null;
}

const NO_EMAIL = 'почта сотрудника неизвестна: доступ по ссылке не выдан, файл приложен вложением';
const VISUAL_NOTE = 'внешний вид не проверен';

/**
 * Выдача проверенного Google-файла: шлюз проверки, право редактора по почте сотрудника,
 * экспорт в рабочую папку и публикация вложениями.
 */
@Injectable()
export class DeliverGoogleFileUseCase {
    constructor(
        private readonly files: GoogleFilesUseCases,
        private readonly drive: GoogleDrivePort,
        private readonly ledgers: VerificationLedgers,
        private readonly emails: EmployeeEmailPort,
        private readonly publish: PublishFileUseCase,
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
    ) {}

    async execute(
        ctx: AgentRunContext,
        input: DeliverGoogleFileInput,
    ): Promise<DeliverGoogleFileResult> {
        const file = await this.files.load(ctx, input.fileId);
        const ledger = this.ledgers.for(ctx);
        const entry = ledger.assertDeliverable({ fileId: file.id, currentVersion: file.version });
        const formats = this.resolveFormats(file.kind, input.formats);

        let webViewLink: string | null = null;
        let linkUnavailableReason: string | null = null;
        if (input.link) {
            const access = await this.grantAccess(ctx, file.id);
            webViewLink = access.granted ? file.webViewLink : null;
            linkUnavailableReason = access.reason;
            if (access.granted) {
                const after = await this.drive.get(file.id);
                ledger.acknowledgeOwnChange({
                    fileId: file.id,
                    fromVersion: file.version,
                    toVersion: after.version,
                });
            }
        }

        const published: string[] = [];
        let exportNote: string | null = null;
        for (const format of formats) {
            let content: Buffer;
            try {
                content = await this.drive.export({ id: file.id, format });
            } catch (error) {
                // Доступ уже выдан: при сбое экспорта пользователь всё равно получает ссылку.
                if (!(error instanceof RemoteDocumentError) || webViewLink === null) throw error;
                exportNote = `экспорт в ${format} не выполнен (${error.message}): файл доступен только по ссылке`;
                continue;
            }
            const name = await this.putInWorkspace(ctx, file.title, format, content);
            const ref = await this.publish.execute({ ctx, name });
            published.push(ref.name);
        }

        const visualSkipped = entry.lastReport.status === 'visual_skipped';
        return {
            webViewLink,
            published,
            remainingIssues: entry.lastReport.issues.map((i) => i.toText()),
            visualSkipped,
            visualNote: visualSkipped ? VISUAL_NOTE : null,
            linkUnavailableReason,
            exportNote,
        };
    }

    private resolveFormats(kind: GoogleFileKind, requested?: ExportFormat[]): ExportFormat[] {
        const list = requested && requested.length > 0 ? requested : [undefined];
        return [...new Set(list.map((format) => GoogleFileKind.resolveFormat(kind, format)))];
    }

    private async grantAccess(
        ctx: AgentRunContext,
        id: Parameters<GoogleDrivePort['grantWriter']>[0]['id'],
    ): Promise<{ granted: boolean; reason: string | null }> {
        const email = await this.emails.findEmail(ctx.userId);
        if (email === null || email.trim() === '') return { granted: false, reason: NO_EMAIL };
        try {
            await this.drive.grantWriter({ id, email });
            return { granted: true, reason: null };
        } catch (error) {
            if (!(error instanceof RemoteDocumentError)) throw error;
            return {
                granted: false,
                reason: `Google отказал в выдаче доступа (${error.message}): файл приложен вложением`,
            };
        }
    }

    private async putInWorkspace(
        ctx: AgentRunContext,
        title: string,
        format: ExportFormat,
        content: Buffer,
    ): Promise<string> {
        const workspace = this.factory.forRun(ctx);
        const stem = title.replace(/[\\/]/g, '_').replace(/\.[^.]*$/, '') || 'file';
        const name = workspace.freeName(WorkspaceFileName.of(`${stem}.${format}`));
        workspace.reserve(name, content.length);
        await this.storage.write(this.factory.workspaceIdOf(ctx), name, content);
        return name.value;
    }
}
