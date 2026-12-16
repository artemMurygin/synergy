import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AttachmentRef, type AgentRunContext } from '../../../shared/agent-capability';
import { PdfProvenanceError, WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { UserFilesPort } from '../domain/ports/user-files.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { ContentHash } from '../domain/verification/content-hash';
import { OfficeFileKind } from '../domain/verification/office-file-kind';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { PublishedFileRegistries } from './published-file-registry';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface PublishFileInput {
    ctx: AgentRunContext;
    name: string;
}

/** Вложение ответа и замечания последнего отчёта проверки, оставшиеся в опубликованном файле. */
export type PublishedFile = AttachmentRef & { readonly remainingIssues: readonly string[] };

/** Расширение -> тип содержимого для публикуемых документов (изображения не публикуются). */
const PUBLISHABLE_TYPES: Readonly<Record<string, string>> = Object.freeze({
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    doc: 'application/msword',
    pdf: 'application/pdf',
    txt: 'text/plain',
});

/**
 * Сохраняет файл рабочей папки как документ пользователя запуска и прикладывает его к ответу.
 * Идемпотентно в запуске: то же имя и тот же хэш содержимого дают прежний fileId.
 * xlsx/docx/pptx публикуются только после проверки той же версии файла (или как неизменённое вложение).
 */
@Injectable()
export class PublishFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly userFiles: UserFilesPort,
        private readonly registries: PublishedFileRegistries,
        private readonly ledgers: VerificationLedgers,
    ) {}

    async execute({ ctx, name }: PublishFileInput): Promise<PublishedFile> {
        const fileName = WorkspaceFileName.of(name);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(fileName)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        }

        const mediaType = mediaTypeOf(fileName.value);
        const content = await this.storage.read(this.factory.workspaceIdOf(ctx), fileName);
        if (content.length === 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Файл пустой: публиковать нечего',
            );
        }

        const registry = this.registries.forRun(ctx);
        // Шлюз проверки до сохранения: непроверенный или изменённый файл не публикуется.
        const remainingIssues = await this.remainingIssues(ctx, fileName, content);
        const hash = createHash('sha256').update(content).digest('hex');
        const knownId = registry.find(fileName.value, hash);
        if (knownId !== undefined) {
            const known = ctx.attachments.list().find((a) => a.fileId === knownId);
            if (known !== undefined) return withIssues(known, remainingIssues);
        }

        const saved = await this.userFiles.saveDocument({
            ownerId: ctx.userId,
            name: fileName.value,
            mediaType,
            buffer: content,
        });
        const ref = AttachmentRef.of({
            fileId: saved.id,
            name: saved.name,
            mediaType: saved.mediaType,
            kind: saved.kind,
            sizeBytes: saved.sizeBytes,
        });
        registry.remember(fileName.value, hash, ref.fileId);
        ctx.attachments.add(ref);
        return withIssues(ref, remainingIssues);
    }

    private async remainingIssues(
        ctx: AgentRunContext,
        fileName: WorkspaceFileName,
        content: Buffer,
    ): Promise<readonly string[]> {
        if (isPdf(fileName.value)) {
            await this.assertPdfPublishable(ctx, content);
            return [];
        }
        if (OfficeFileKind.fromFileName(fileName.value) === null) return [];
        const report = this.ledgers
            .for(ctx)
            .assertPublishable({ fileName: fileName.value, hash: ContentHash.of(content) });
        return report === null ? [] : report.issues.map((issue) => issue.toText());
    }

    /** PDF публикуется только как экспорт проверенного исходника, не изменённого с момента экспорта. */
    private async assertPdfPublishable(ctx: AgentRunContext, content: Buffer): Promise<void> {
        const ledger = this.ledgers.for(ctx);
        const pdfHash = ContentHash.of(content);
        const sourceName = ledger.pdfSourceName(pdfHash);
        const sourceHash = sourceName === null ? null : await this.currentHash(ctx, sourceName);
        if (!ledger.isPublishablePdf(pdfHash, sourceHash)) {
            throw new PdfProvenanceError('PDF нужно получить экспортом из проверенного файла');
        }
    }

    /** Хэш текущего содержимого исходника; `null`, если файла в папке уже нет. */
    private async currentHash(
        ctx: AgentRunContext,
        sourceName: string,
    ): Promise<ContentHash | null> {
        const source = WorkspaceFileName.of(sourceName);
        if (!this.factory.forRun(ctx).has(source)) return null;
        return ContentHash.of(await this.storage.read(this.factory.workspaceIdOf(ctx), source));
    }
}

function withIssues(ref: AttachmentRef, remainingIssues: readonly string[]): PublishedFile {
    return {
        fileId: ref.fileId,
        name: ref.name,
        mediaType: ref.mediaType,
        kind: ref.kind,
        sizeBytes: ref.sizeBytes,
        remainingIssues,
    };
}

function isPdf(name: string): boolean {
    return name.toLowerCase().endsWith('.pdf');
}

function mediaTypeOf(name: string): string {
    const dot = name.lastIndexOf('.');
    const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    const mediaType = Object.hasOwn(PUBLISHABLE_TYPES, extension)
        ? PUBLISHABLE_TYPES[extension]
        : undefined;
    if (mediaType === undefined) {
        throw new WorkspaceError(
            WorkspaceErrorCode.UnsupportedKind,
            `Этот тип файла публиковать нельзя. Допустимые типы: ${Object.keys(PUBLISHABLE_TYPES).join(', ')}`,
        );
    }
    return mediaType;
}
