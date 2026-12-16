import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import {
    DocumentVerificationRequiredError,
    PdfExportNotVerifiedError,
    PdfExportUnavailableError,
    UnsupportedExportKindError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../domain/errors';
import {
    DocumentRendererPort,
    RenderTimeoutError,
    RenderUnavailableError,
} from '../domain/ports/document-renderer.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { RunWorkspace } from '../domain/run-workspace';
import { ContentHash } from '../domain/verification/content-hash';
import { OfficeFileKind } from '../domain/verification/office-file-kind';
import { PdfProvenance } from '../domain/verification/pdf-provenance';
import type { VerificationLedger } from '../domain/verification/verification-ledger';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface ExportPdfSettings {
    /** Папка для временных файлов рендера (профиль и промежуточные файлы создаются внутри). */
    readonly workDir: string;
}

export const EXPORT_PDF_SETTINGS = Symbol('EXPORT_PDF_SETTINGS');

export interface ExportPdfResult {
    readonly pdfName: string;
    readonly sizeBytes: number;
}

const EXPORTABLE: readonly OfficeFileKind[] = ['document', 'presentation'];

/**
 * Экспорт проверенного docx/pptx в PDF рабочей папки. Рендер отдельный от проверки: PDF из журнала
 * проверок не переиспользуется. В журнал пишется происхождение, по которому PDF публикуется.
 */
@Injectable()
export class ExportPdfUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly renderer: DocumentRendererPort,
        private readonly ledgers: VerificationLedgers,
        private readonly settings: ExportPdfSettings,
    ) {}

    /** Вход для инструмента агента: папка и журнал берутся из контекста запуска. */
    run(ctx: AgentRunContext, name: string): Promise<ExportPdfResult> {
        return this.execute({
            workspace: this.factory.forRun(ctx),
            workspaceId: this.factory.workspaceIdOf(ctx),
            ledger: this.ledgers.for(ctx),
            name,
        });
    }

    async execute(input: {
        workspace: RunWorkspace;
        /** Идентификатор папки запуска в хранилище. */
        workspaceId: string;
        ledger: VerificationLedger;
        name: string;
    }): Promise<ExportPdfResult> {
        const { workspace, workspaceId, ledger } = input;
        const source = WorkspaceFileName.of(input.name);
        const kind = OfficeFileKind.fromFileName(source.value);
        if (kind === null || !EXPORTABLE.includes(kind)) {
            throw new UnsupportedExportKindError(
                'Экспорт в PDF поддерживается только для файлов docx и pptx',
            );
        }
        if (!workspace.has(source)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${source.value}» не найден в рабочей папке`,
            );
        }

        const data = await this.storage.read(workspaceId, source);
        const sourceHash = ContentHash.of(data);
        assertVerified(ledger, source.value, sourceHash);

        let pdf: Buffer;
        try {
            ({ pdf } = await this.renderer.render({
                file: data,
                fileName: source.value,
                kind,
                workDir: this.settings.workDir,
            }));
        } catch (error) {
            if (error instanceof RenderUnavailableError || error instanceof RenderTimeoutError) {
                throw new PdfExportUnavailableError('экспорт в PDF сейчас недоступен', error);
            }
            throw error;
        }

        const target = WorkspaceFileName.of(`${stemOf(source.value)}.pdf`);
        await this.write(workspace, workspaceId, target, pdf);
        ledger.recordPdfExport(
            PdfProvenance.of({
                pdfName: target.value,
                pdfHash: ContentHash.of(pdf),
                sourceName: source.value,
                sourceHash,
            }),
        );
        return { pdfName: target.value, sizeBytes: pdf.length };
    }

    /** Запись с резервом места до записи; при сбое учёт возвращается к прежнему. */
    private async write(
        workspace: RunWorkspace,
        workspaceId: string,
        name: WorkspaceFileName,
        data: Buffer,
    ): Promise<void> {
        const previousSize = workspace.has(name) ? workspace.sizeOf(name) : undefined;
        if (previousSize === undefined) workspace.reserve(name, data.length);
        else workspace.resize(name, data.length);
        try {
            await this.storage.write(workspaceId, name, data);
        } catch (error) {
            if (previousSize === undefined) workspace.release(name);
            else workspace.resize(name, previousSize);
            throw error;
        }
    }
}

function assertVerified(ledger: VerificationLedger, fileName: string, hash: ContentHash): void {
    try {
        ledger.assertPublishable({ fileName, hash });
    } catch (error) {
        if (error instanceof DocumentVerificationRequiredError) {
            throw new PdfExportNotVerifiedError(
                'Файл требует проверки: сначала вызовите file_verify для текущей версии',
                error,
            );
        }
        throw error;
    }
}

function stemOf(fileName: string): string {
    const dot = fileName.lastIndexOf('.');
    return dot <= 0 ? fileName : fileName.slice(0, dot);
}
