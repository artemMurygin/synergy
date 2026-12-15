import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability';
import {
    DocumentReviewUnavailableError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../domain/errors';
import {
    DocumentRendererPort,
    RenderTimeoutError,
    RenderUnavailableError,
} from '../domain/ports/document-renderer.port';
import { DocumentReviewPort } from '../domain/ports/document-review.port';
import { ImageResizerPort } from '../domain/ports/image-resizer.port';
import { PageRasterizerPort } from '../domain/ports/page-rasterizer.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { ContentHash } from '../domain/verification/content-hash';
import { DeterministicChecks, type CellValue } from '../domain/verification/deterministic-checks';
import type { DocumentIssue } from '../domain/verification/document-issue';
import { OfficeFileKind } from '../domain/verification/office-file-kind';
import { PageSelection } from '../domain/verification/page-selection';
import { VerificationReport } from '../domain/verification/verification-report';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface VerifyOfficeFileSettings {
    readonly reviewMaxPages: number;
    readonly reviewImageMaxSidePx: number;
    /** Папка для временных файлов рендера (профиль и промежуточные файлы создаются внутри). */
    readonly workDir: string;
}

export const VERIFY_OFFICE_FILE_SETTINGS = Symbol('VERIFY_OFFICE_FILE_SETTINGS');

/**
 * Проверка xlsx/docx/pptx рабочей папки: детерминированные проверки по всему файлу и визуальная
 * оценка выбранных страниц. Изображения живут только внутри вызова; агенту возвращается текст отчёта.
 */
@Injectable()
export class VerifyOfficeFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly renderer: DocumentRendererPort,
        private readonly rasterizer: PageRasterizerPort,
        private readonly review: DocumentReviewPort,
        private readonly resizer: ImageResizerPort,
        private readonly ledgers: VerificationLedgers,
        private readonly settings: VerifyOfficeFileSettings,
        private readonly logger?: PinoLogger,
    ) {}

    async execute(ctx: AgentRunContext, fileName: string): Promise<string> {
        const name = WorkspaceFileName.of(fileName);
        const kind = OfficeFileKind.fromFileName(name.value);
        if (kind === null) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'Проверяются только файлы xlsx, docx и pptx',
            );
        }
        if (!this.factory.forRun(ctx).has(name)) {
            throw new WorkspaceError(
                WorkspaceErrorCode.NotFound,
                `Файл «${name.value}» не найден в рабочей папке`,
            );
        }
        // Сбой чтения не маскируется под «визуальная оценка не выполнена»: файл остаётся непроверенным.
        const data = await this.storage.read(this.factory.workspaceIdOf(ctx), name);
        // Версия берётся из снимка до рендера: правка во время проверки сделает отчёт устаревшим.
        const hash = ContentHash.of(data);
        const ledger = this.ledgers.for(ctx);

        const { report, pageTexts } = await this.buildReport({
            data,
            fileName: name.value,
            kind,
            previous: ledger.previousPageTexts(name.value),
        });
        ledger.recordCheck({ fileName: name.value, hash, report, pageTexts });
        return report.toText();
    }

    private async buildReport(input: {
        data: Buffer;
        fileName: string;
        kind: OfficeFileKind;
        previous: readonly string[] | null;
    }): Promise<{ report: VerificationReport; pageTexts: string[] }> {
        const { kind } = input;
        let rendered;
        try {
            rendered = await this.renderer.render({
                file: input.data,
                fileName: input.fileName,
                kind,
                workDir: this.settings.workDir,
            });
        } catch (error) {
            if (!isRenderFailure(error)) throw error;
            return this.skipped(error, [], 0, input.fileName, kind);
        }

        const analysis = await this.rasterizer.analyze({
            pdf: rendered.pdf,
            maxSidePx: this.settings.reviewImageMaxSidePx,
        });
        const cells =
            kind === 'spreadsheet' && rendered.recalculatedXlsx !== undefined
                ? await readCells(rendered.recalculatedXlsx)
                : undefined;
        const deterministic = DeterministicChecks.run({ kind, pages: analysis, cells });
        const pageTexts = analysis.map((p) => p.text);
        const totalPages = analysis.length;
        const selected = PageSelection.pick(
            totalPages,
            PageSelection.changed(pageTexts, input.previous),
            this.settings.reviewMaxPages,
        );

        let reviewed: DocumentIssue[] = [];
        try {
            if (selected.length > 0) {
                const pages = await this.rasterizer.render({
                    pdf: rendered.pdf,
                    pages: selected,
                    maxSidePx: this.settings.reviewImageMaxSidePx,
                });
                const images = await Promise.all(
                    pages.map(async (p) => ({
                        page: p.page,
                        jpeg: await this.resizer.toJpeg(p.png, this.settings.reviewImageMaxSidePx),
                    })),
                );
                reviewed = (await this.review.review({ kind, images })).issues;
            }
        } catch (error) {
            if (!isRenderFailure(error) && !(error instanceof DocumentReviewUnavailableError)) {
                throw error;
            }
            return this.skipped(error, deterministic, totalPages, input.fileName, kind, pageTexts);
        }

        const issues = [...deterministic, ...reviewed];
        const base = { reviewedPages: selected, totalPages };
        return {
            report:
                issues.length === 0
                    ? VerificationReport.accepted(base)
                    : VerificationReport.withIssues({ issues, ...base }),
            pageTexts,
        };
    }

    private skipped(
        error: Error,
        issues: readonly DocumentIssue[],
        totalPages: number,
        fileName: string,
        kind: OfficeFileKind,
        pageTexts: string[] = [],
    ): { report: VerificationReport; pageTexts: string[] } {
        this.logger?.warn({ err: error, fileName, kind }, 'Visual review of office file skipped');
        return {
            report: VerificationReport.visualSkipped({
                reason: error.message.trim() === '' ? 'причина не указана' : error.message,
                issues,
                totalPages,
            }),
            pageTexts,
        };
    }
}

function isRenderFailure(error: unknown): error is RenderUnavailableError | RenderTimeoutError {
    return error instanceof RenderUnavailableError || error instanceof RenderTimeoutError;
}

/** Значения ячеек пересчитанной книги; ошибки формул приходят как `{ error }`. */
async function readCells(xlsx: Buffer): Promise<CellValue[]> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
    const cells: CellValue[] = [];
    wb.eachSheet((ws) => {
        ws.eachRow((row) => {
            row.eachCell((cell) => {
                cells.push({ sheet: ws.name, address: cell.address, value: cellText(cell.value) });
            });
        });
    });
    return cells;
}

function cellText(value: ExcelJS.CellValue): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
        if ('error' in value) return value.error;
        if ('result' in value) return value.result === undefined ? '' : cellText(value.result);
        if ('richText' in value) return value.richText.map((r) => r.text).join('');
        if ('text' in value) return value.text;
        if (value instanceof Date) return value.toISOString();
        return '';
    }
    return String(value);
}
