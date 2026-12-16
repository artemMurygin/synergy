import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability';
import {
    DocumentReviewUnavailableError,
    VerificationInternalError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../domain/errors';
import {
    DocumentRendererPort,
    RenderTimeoutError,
    RenderUnavailableError,
} from '../domain/ports/document-renderer.port';
import { DocumentReviewPort } from '../domain/ports/document-review.port';
import { InstalledFontsPort } from '../domain/ports/installed-fonts.port';
import { ImageResizerPort } from '../domain/ports/image-resizer.port';
import { OoxmlValidatorPort } from '../domain/ports/ooxml-validator.port';
import { PageRasterizerPort, type PageAnalysis } from '../domain/ports/page-rasterizer.port';
import { SpreadsheetPort } from '../domain/ports/spreadsheet.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { ContentHash } from '../domain/verification/content-hash';
import type { DesignAssessment } from '../domain/verification/design-assessment';
import { DeterministicChecks, type CellValue } from '../domain/verification/deterministic-checks';
import { DocumentIssue } from '../domain/verification/document-issue';
import { OfficeFileKind } from '../domain/verification/office-file-kind';
import { PageSelection } from '../domain/verification/page-selection';
import { VerificationReport } from '../domain/verification/verification-report';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface VerifyOfficeFileSettings {
    readonly reviewMaxPages: number;
    readonly reviewImageMaxSidePx: number;
    /** Порог итоговой оценки оформления: ниже — «есть замечания по оформлению». */
    readonly reviewDesignMinScore: number;
    /** Текст критериев оценки оформления (design-rubric.md). */
    readonly rubric: string;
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
        private readonly spreadsheet: SpreadsheetPort,
        private readonly validator: OoxmlValidatorPort,
        private readonly installedFonts: InstalledFontsPort,
        /** Семейства фирменных шрифтов (display и body из brand.json). */
        private readonly brandFamilies: readonly string[],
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

        let built;
        try {
            built = await this.buildReport({
                data,
                fileName: name.value,
                kind,
                previous: ledger.previousPageTexts(name.value),
            });
        } catch (error) {
            // Непредвиденная ошибка: файл остаётся непроверенным, подробности только в логе.
            this.logger?.error(
                { err: error, fileName: name.value },
                'Office file verification failed',
            );
            throw new VerificationInternalError(asError(error));
        }
        const { report, pageTexts } = built;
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
        // Структура проверяется до рендера: повреждённый файл не конвертируется.
        const structure = await this.validator.validate({ file: input.data, kind });
        if (structure.length > 0) {
            return {
                report: VerificationReport.withIssues({
                    issues: structure,
                    reviewedPages: [],
                    totalPages: 0,
                }),
                pageTexts: [],
            };
        }

        const fontIssues = await this.brandFontIssues(input.data, kind);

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
            return this.skipped(error, fontIssues, 0, input.fileName, kind);
        }

        // Разбор PDF и чтение ячеек — раздельно: сбой одной части не отменяет проверки по другой.
        let analysis: PageAnalysis[] | undefined;
        let analysisError: Error | undefined;
        try {
            analysis = await this.rasterizer.analyze({
                pdf: rendered.pdf,
                maxSidePx: this.settings.reviewImageMaxSidePx,
            });
        } catch (error) {
            analysisError = asError(error);
        }
        let cells: CellValue[] | undefined;
        let cellsError: Error | undefined;
        if (kind === 'spreadsheet' && rendered.recalculatedXlsx !== undefined) {
            try {
                cells = await this.spreadsheet.cellValues(rendered.recalculatedXlsx);
            } catch (error) {
                cellsError = asError(error);
            }
        }
        const deterministic = [
            ...fontIssues,
            ...DeterministicChecks.run({ kind, pages: analysis ?? [], cells }),
        ];
        const partialError = analysisError ?? cellsError;
        if (analysis === undefined || partialError !== undefined) {
            const reason = partialError ?? new Error('причина не указана');
            const prefix =
                analysisError !== undefined
                    ? 'не удалось разобрать PDF'
                    : 'не удалось прочитать ячейки пересчитанной книги';
            return this.skipped(
                new Error(`${prefix}: ${reason.message}`),
                deterministic,
                analysis?.length ?? 0,
                input.fileName,
                kind,
                (analysis ?? []).map((p) => p.text),
                reason,
            );
        }
        const pageTexts = analysis.map((p) => p.text);
        const totalPages = analysis.length;
        const selected = PageSelection.pick(
            totalPages,
            PageSelection.changed(pageTexts, input.previous),
            this.settings.reviewMaxPages,
        );

        let reviewed: DocumentIssue[] = [];
        let design: DesignAssessment | undefined;
        if (selected.length > 0) {
            const images = await this.pageImages(rendered.pdf, selected);
            try {
                const result = await this.review.review({
                    kind,
                    images,
                    rubric: this.settings.rubric,
                });
                reviewed = result.defects;
                design = result.design;
            } catch (error) {
                if (!(error instanceof DocumentReviewUnavailableError)) throw error;
                return this.skipped(
                    error,
                    deterministic,
                    totalPages,
                    input.fileName,
                    kind,
                    pageTexts,
                );
            }
        }

        return {
            report: VerificationReport.evaluate({
                issues: [...deterministic, ...reviewed],
                design,
                threshold: this.settings.reviewDesignMinScore,
                reviewedPages: selected,
                totalPages,
            }),
            pageTexts,
        };
    }

    /** Фирменный шрифт используется в файле, но не установлен на сервере: отрисовка (и PDF) неточны. */
    private async brandFontIssues(data: Buffer, kind: OfficeFileKind): Promise<DocumentIssue[]> {
        const availability = await this.installedFonts.check(this.brandFamilies).catch(() => null);
        if (availability?.state !== 'missing') return [];
        const used = await usedTypefaces(data, kind);
        return availability.missingFamilies
            .filter((family) =>
                used.some((face) => face === family || face.startsWith(`${family} `)),
            )
            .map((family) =>
                DocumentIssue.of({
                    source: 'deterministic',
                    kind: 'font',
                    page: null,
                    location: null,
                    description: `фирменный шрифт ${family} не установлен на сервере, отрисовка неточна`,
                }),
            );
    }

    private async pageImages(
        pdf: Buffer,
        pages: number[],
    ): Promise<{ page: number; jpeg: Buffer }[]> {
        const rendered = await this.rasterizer.render({
            pdf,
            pages,
            maxSidePx: this.settings.reviewImageMaxSidePx,
        });
        return Promise.all(
            rendered.map(async (p) => ({
                page: p.page,
                jpeg: await this.resizer.toJpeg(p.png, this.settings.reviewImageMaxSidePx),
            })),
        );
    }

    private skipped(
        error: Error,
        issues: readonly DocumentIssue[],
        totalPages: number,
        fileName: string,
        kind: OfficeFileKind,
        pageTexts: string[] = [],
        logged: Error = error,
    ): { report: VerificationReport; pageTexts: string[] } {
        this.logger?.warn({ err: logged, fileName, kind }, 'Visual review of office file skipped');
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

const TYPEFACE_PATTERNS: Record<OfficeFileKind, { files: RegExp; attr: RegExp }> = {
    presentation: {
        files: /^ppt\/.+\.xml$/,
        attr: /<a:(?:latin|ea|cs)\b[^>]*\btypeface="([^"]+)"/g,
    },
    document: {
        files: /^word\/.+\.xml$/,
        attr: /<w:rFonts\b[^>]*?\bw:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"/g,
    },
    spreadsheet: {
        files: /^xl\/styles\.xml$/,
        attr: /<font\b[^>]*>[\s\S]*?<name\b[^>]*\bval="([^"]+)"/g,
    },
};

/** Имена шрифтов, которые файл использует явно; архив не читается — пустой список. */
async function usedTypefaces(data: Buffer, kind: OfficeFileKind): Promise<string[]> {
    const pattern = TYPEFACE_PATTERNS[kind];
    try {
        const zip = await JSZip.loadAsync(data);
        const names = new Set<string>();
        for (const entry of zip.file(pattern.files)) {
            const xml = await entry.async('string');
            for (const match of xml.matchAll(pattern.attr)) {
                names.add(match[1]);
            }
        }
        return [...names];
    } catch {
        return [];
    }
}

function asError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
}

function isRenderFailure(error: unknown): error is RenderUnavailableError | RenderTimeoutError {
    return error instanceof RenderUnavailableError || error instanceof RenderTimeoutError;
}
