import { AgentRunContext, type AttachmentRef } from '../../../../shared/agent-capability';
import { DocxUseCases } from '../../application/docx.use-cases';
import { ImportFileUseCase } from '../../application/import-file.use-case';
import { PresentationUseCases } from '../../application/presentation.use-cases';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { VerifyOfficeFileUseCase } from '../../application/verify-office-file.use-case';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceFilesUseCases } from '../../application/workspace-files.use-cases';
import { XlsxUseCases } from '../../application/xlsx.use-cases';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';
import { Presentation } from '../../infrastructure/presentation/presentation';
import { createFileTools, type FileToolsDeps } from '../../interface/agent/file-tools';
import { createPresentationTools } from '../../interface/agent/presentation-tools';
import {
    FakeDocumentRenderer,
    FakeDocumentReview,
    FakeImageResizer,
    FakeOoxmlValidator,
    FakePageRasterizer,
} from './verification-doubles';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PPTX_TYPE =
    'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** Двойник модуля files: вложения пользователя и сохранённые (опубликованные) документы в памяти. */
export class FakeUserFiles extends UserFilesPort {
    readonly saved: SaveDocumentInput[] = [];
    private readonly stored = new Map<string, { ref: UserFileRef; data: Buffer }>();

    attach(id: string, name: string, mediaType: string, data: Buffer): void {
        this.stored.set(id, {
            ref: { id, name, mediaType, kind: 'document', sizeBytes: data.length },
            data,
        });
    }

    findOwned(ownerId: string, fileId: string): Promise<FindOwnedFileResult> {
        const item = this.stored.get(fileId);
        if (ownerId !== 'u1' || item === undefined) return Promise.resolve({ status: 'not_found' });
        return Promise.resolve({ status: 'found', file: item.ref });
    }

    open(fileId: string): Promise<Buffer | null> {
        return Promise.resolve(this.stored.get(fileId)?.data ?? null);
    }

    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        return Promise.resolve({
            id: `gen-${String(this.saved.length)}`,
            name: input.name,
            mediaType: input.mediaType,
            kind: 'document',
            sizeBytes: input.buffer.length,
        });
    }
}

/**
 * Сквозная сборка специалистов по файлам и презентациям на одном запуске (`ctx`):
 * настоящие адаптеры docx/xlsx/pptx и метрики текста, двойники рендера, растеризатора и модели оценки.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function buildE2e(maxRounds = 3) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 20, maxBytes: 20_000_000 }),
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const published: AttachmentRef[] = [];
    ctx.attachments.subscribe((file) => published.push(file));
    const ledgers = new VerificationLedgers(maxRounds);
    const userFiles = new FakeUserFiles();
    const renderer = new FakeDocumentRenderer();
    const rasterizer = new FakePageRasterizer();
    const review = new FakeDocumentReview();
    const presentationAdapter = new Presentation();
    const deps: FileToolsDeps = {
        viewImage: null,
        importFile: new ImportFileUseCase(factory, storage, userFiles, ledgers),
        files: new WorkspaceFilesUseCases(factory, storage, ledgers),
        xlsx: new XlsxUseCases(factory, storage, new ExcelJsSpreadsheet()),
        docx: new DocxUseCases(factory, storage, new DocxWordDocument(), ledgers),
        presentation: new PresentationUseCases(factory, storage, presentationAdapter, ledgers, {
            readMaxChars: 20_000,
        }),
        verify: new VerifyOfficeFileUseCase(
            factory,
            storage,
            renderer,
            rasterizer,
            review,
            new FakeImageResizer(),
            ledgers,
            new ExcelJsSpreadsheet(),
            new FakeOoxmlValidator(),
            {
                reviewMaxPages: 12,
                reviewImageMaxSidePx: 800,
                workDir: '/tmp/e2e-work',
                reviewDesignMinScore: 4,
                rubric: '',
            },
        ),
        publish: new PublishFileUseCase(
            factory,
            storage,
            userFiles,
            new PublishedFileRegistries(),
            ledgers,
        ),
    };
    return {
        ctx,
        published,
        userFiles,
        renderer,
        rasterizer,
        review,
        filesTools: createFileTools(deps, ctx),
        presentationTools: createPresentationTools(deps, ctx),
    };
}
