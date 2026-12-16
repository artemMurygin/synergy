import { FontAvailability } from '../../domain/brand/font-availability';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentRunContext, type AttachmentRef } from '../../../../shared/agent-capability';
import { DocxUseCases } from '../../application/docx.use-cases';
import { ExportPdfUseCase } from '../../application/export-pdf.use-case';
import { ImportFileUseCase } from '../../application/import-file.use-case';
import { PresentationUseCases } from '../../application/presentation.use-cases';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { RunScriptUseCase } from '../../application/run-script.use-case';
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
import type { OoxmlValidatorPort } from '../../domain/ports/ooxml-validator.port';
import { ScriptExecutionLimits } from '../../domain/script-execution-limits';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { DiskWorkspaceStorage } from '../../infrastructure/disk-workspace-storage';
import { RenderSemaphore } from '../../infrastructure/libreoffice/render-semaphore';
import { DiskWorkspaceInspector } from '../../infrastructure/scripts/disk-workspace-inspector';
import { NodeScriptRunner } from '../../infrastructure/scripts/node-script-runner';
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
export interface E2eOptions {
    maxRounds?: number;
    maxFiles?: number;
    /** Настоящие диск, `NodeScriptRunner` и `run_script`; иначе рабочая папка в памяти без скриптов. */
    scripts?: boolean;
    /** Подмена проверки структуры OOXML (по умолчанию двойник без дефектов). */
    validator?: OoxmlValidatorPort;
}

const SCRIPT_LIMITS = ScriptExecutionLimits.of({
    timeoutSec: 60,
    timeoutMaxSec: 180,
    memoryMb: 512,
    outputMaxChars: 4000,
    maxConcurrent: 2,
    queueWaitSec: 5,
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function buildE2e(options: E2eOptions | number = {}) {
    const opts: E2eOptions = typeof options === 'number' ? { maxRounds: options } : options;
    const maxRounds = opts.maxRounds ?? 3;
    const root =
        opts.scripts === true ? mkdtempSync(join(realpathSync(tmpdir()), 'e2e-scripts-')) : null;
    const storage = root === null ? new InMemoryWorkspaceStorage() : new DiskWorkspaceStorage(root);
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: opts.maxFiles ?? 20, maxBytes: 20_000_000 }),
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
    const script =
        root === null
            ? null
            : {
                  run: new RunScriptUseCase(
                      factory,
                      ledgers,
                      new RenderSemaphore(SCRIPT_LIMITS.maxConcurrent),
                      new DiskWorkspaceInspector(),
                      new NodeScriptRunner({
                          memoryMb: SCRIPT_LIMITS.memoryMb,
                          outputMaxChars: SCRIPT_LIMITS.outputMaxChars,
                          brandRoot: join(process.cwd(), 'brand'),
                      }),
                      SCRIPT_LIMITS,
                      (workspaceId) => join(root, workspaceId),
                  ),
                  limits: SCRIPT_LIMITS,
              };
    const deps: FileToolsDeps = {
        script,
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
            opts.validator ?? new FakeOoxmlValidator(),
            { check: () => Promise.resolve(FontAvailability.unknown()) },
            { list: () => Promise.resolve([]) },
            ['Onest', 'Raleway'],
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
        exportPdf: new ExportPdfUseCase(factory, storage, renderer, ledgers, {
            workDir: '/tmp/e2e-work',
        }),
    };
    return {
        cleanup: (): void => {
            if (root !== null) rmSync(root, { recursive: true, force: true });
        },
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
