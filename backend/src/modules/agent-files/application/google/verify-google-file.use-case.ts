import { Injectable } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { RemoteDocumentError } from '../../domain/errors';
import type { GoogleFile } from '../../domain/google/google-file';
import { DocumentReviewPort } from '../../domain/ports/document-review.port';
import { GoogleDocsPort } from '../../domain/ports/google-docs.port';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleSheetsPort } from '../../domain/ports/google-sheets.port';
import { GoogleSlidesPort } from '../../domain/ports/google-slides.port';
import { ImageResizerPort } from '../../domain/ports/image-resizer.port';
import { PageRasterizerPort, type PageAnalysis } from '../../domain/ports/page-rasterizer.port';
import {
    DeterministicChecks,
    type DeterministicInput,
} from '../../domain/verification/deterministic-checks';
import type { DocumentIssue } from '../../domain/verification/document-issue';
import { PageSelection } from '../../domain/verification/page-selection';
import { VerificationReport } from '../../domain/verification/verification-report';
import { GoogleFilesUseCases } from './google-files.use-cases';
import { SlideChangeJournal } from './slide-change-journal';
import { VerificationLedgers } from './verification-ledgers';

export interface VerifyGoogleFileSettings {
    readonly reviewMaxPages: number;
    readonly reviewImageMaxSidePx: number;
}

export const VERIFY_GOOGLE_FILE_SETTINGS = Symbol('VERIFY_GOOGLE_FILE_SETTINGS');

const THUMBNAIL_PARALLELISM = 4;
/** Страница чтения текста документа и потолок числа страниц чтения (защита от бесконечного цикла). */
const DOC_TEXT_PAGE = 500_000;
const DOC_TEXT_MAX_PAGES = 4;

interface Evidence {
    deterministic: DocumentIssue[];
    totalPages: number;
    selected: number[];
    /** Загружает изображения выбранных страниц (JPEG); бросает при ошибке рендера. */
    images: () => Promise<{ page: number; jpeg: Buffer }[]>;
}

/**
 * Проверка Google-файла: детерминированные проверки по всему файлу и визуальная оценка выбранных
 * страниц. Изображения живут только внутри вызова; агенту возвращается текст отчёта.
 */
@Injectable()
export class VerifyGoogleFileUseCase {
    constructor(
        private readonly files: GoogleFilesUseCases,
        private readonly drive: GoogleDrivePort,
        private readonly slides: GoogleSlidesPort,
        private readonly sheets: GoogleSheetsPort,
        private readonly docs: GoogleDocsPort,
        private readonly rasterizer: PageRasterizerPort,
        private readonly review: DocumentReviewPort,
        private readonly resizer: ImageResizerPort,
        private readonly ledgers: VerificationLedgers,
        private readonly journal: SlideChangeJournal,
        private readonly settings: VerifyGoogleFileSettings,
        private readonly logger?: PinoLogger,
    ) {}

    async execute(ctx: AgentRunContext, fileId: string): Promise<string> {
        const file = await this.files.load(ctx, fileId);
        const report = await this.buildReport(ctx, file);
        // Версия берётся из снимка до проверки: правка во время проверки сделает отчёт устаревшим.
        this.ledgers.for(ctx).recordCheck({ fileId: file.id, version: file.version, report });
        return report.toText();
    }

    private async buildReport(ctx: AgentRunContext, file: GoogleFile): Promise<VerificationReport> {
        // Сбой чтения содержимого (slides.read, sheets.readAllValues) не маскируется
        // под «визуальная оценка пропущена»: ошибка уходит вызывающему слою, файл остаётся непроверенным.
        const evidence = await this.collect(ctx, file);

        let reviewed: { status: 'accepted' | 'issues'; issues: DocumentIssue[] };
        try {
            const images = await evidence.images();
            reviewed = await this.review.review({ kind: file.kind, images });
        } catch (error) {
            this.logger?.warn(
                { err: error, fileId: file.id, kind: file.kind },
                'Visual review of Google file skipped',
            );
            return VerificationReport.visualSkipped({
                reason: messageOf(error),
                issues: evidence.deterministic,
                totalPages: evidence.totalPages,
            });
        }

        const issues = [...evidence.deterministic, ...reviewed.issues];
        const base = { reviewedPages: evidence.selected, totalPages: evidence.totalPages };
        return issues.length === 0
            ? VerificationReport.accepted(base)
            : VerificationReport.withIssues({ issues, ...base });
    }

    private async collect(ctx: AgentRunContext, file: GoogleFile): Promise<Evidence> {
        if (file.kind === 'presentation') return this.collectSlides(ctx, file);
        return this.collectPdfPages(file);
    }

    private async collectSlides(ctx: AgentRunContext, file: GoogleFile): Promise<Evidence> {
        const summaries = await this.slides.read(file.id);
        const deterministic = DeterministicChecks.run({
            kind: 'presentation',
            slides: summaries.map((s) => ({
                number: s.number,
                text: s.text,
                imageCount: s.hasImages ? 1 : 0,
                chartCount: s.hasCharts ? 1 : 0,
            })),
            text: '',
        });
        const changedIds = this.journal.changed(ctx, file.id);
        const changed = summaries.filter((s) => changedIds.has(s.objectId)).map((s) => s.number);
        const selected = PageSelection.pick(
            summaries.length,
            changed,
            this.settings.reviewMaxPages,
        );
        const byNumber = new Map(summaries.map((s) => [s.number, s.objectId]));
        return {
            deterministic,
            totalPages: summaries.length,
            selected,
            images: async () => {
                const out: { page: number; jpeg: Buffer }[] = [];
                for (let i = 0; i < selected.length; i += THUMBNAIL_PARALLELISM) {
                    const batch = selected.slice(i, i + THUMBNAIL_PARALLELISM);
                    out.push(
                        ...(await Promise.all(
                            batch.map(async (page) => {
                                const raw = await this.slides.thumbnail({
                                    id: file.id,
                                    slideObjectId: byNumber.get(page) ?? '',
                                });
                                return {
                                    page,
                                    jpeg: await this.resizer.toJpeg(
                                        raw,
                                        this.settings.reviewImageMaxSidePx,
                                    ),
                                };
                            }),
                        )),
                    );
                }
                return out;
            },
        };
    }

    private async collectPdfPages(file: GoogleFile): Promise<Evidence> {
        const sheets =
            file.kind === 'spreadsheet' ? await this.sheets.readAllValues(file.id) : undefined;
        const sheetChecks: DeterministicInput | undefined = sheets && {
            kind: 'spreadsheet',
            sheets: sheets.map((s) => ({ name: s.sheet, rows: s.rows })),
            text: '',
        };
        const dataIssues = sheetChecks ? DeterministicChecks.run(sheetChecks) : [];

        let pdf: Buffer;
        let analysis: PageAnalysis[];
        try {
            pdf = await this.drive.export({ id: file.id, format: 'pdf' });
            analysis = await this.rasterizer.analyze({
                pdf,
                maxSidePx: this.settings.reviewImageMaxSidePx,
            });
        } catch (error) {
            // Ошибка рендера не отменяет проверок по данным: визуальная часть будет пропущена.
            const textIssues =
                file.kind === 'document' ? await this.documentTextIssues(file.id) : [];
            return {
                deterministic: [...dataIssues, ...textIssues],
                totalPages: 0,
                selected: [],
                images: () =>
                    Promise.reject(error instanceof Error ? error : new Error('ошибка рендера')),
            };
        }
        const totalPages = analysis.length;
        const pageIssues = DeterministicChecks.run({
            kind: file.kind,
            pages: analysis.map((p) => ({ number: p.page, text: p.text, nearlyBlank: p.blank })),
            text: '',
        });
        // Маркеры документа ищутся по тексту всех страниц PDF: без отдельного экспорта, по всему файлу.
        const textIssues =
            file.kind === 'document'
                ? DeterministicChecks.run({
                      kind: 'document',
                      text: analysis.map((p) => p.text).join('\n'),
                  })
                : [];
        const selected = PageSelection.pick(totalPages, [], this.settings.reviewMaxPages);
        return {
            deterministic: [...dataIssues, ...textIssues, ...pageIssues],
            totalPages,
            selected,
            // Полноразмерно растеризуются только выбранные страницы.
            images: async () => {
                const rendered = await this.rasterizer.render({
                    pdf,
                    pages: selected,
                    maxSidePx: this.settings.reviewImageMaxSidePx,
                });
                return Promise.all(
                    rendered.map(async (p) => ({
                        page: p.page,
                        jpeg: await this.resizer.toJpeg(p.png, this.settings.reviewImageMaxSidePx),
                    })),
                );
            },
        };
    }

    /** Запасной путь без PDF: текст через экспорт; его сбой не делает файл непроверяемым. */
    private async documentTextIssues(id: GoogleFile['id']): Promise<DocumentIssue[]> {
        let text = '';
        try {
            let offset = 0;
            for (let i = 0; i < DOC_TEXT_MAX_PAGES; i += 1) {
                const chunk = await this.docs.readText({ id, offset, limit: DOC_TEXT_PAGE });
                text += chunk.text;
                if (chunk.nextOffset === undefined) break;
                offset = chunk.nextOffset;
            }
        } catch (error) {
            if (!(error instanceof RemoteDocumentError)) throw error;
            this.logger?.warn({ err: error, fileId: id }, 'Document text check skipped');
            return [];
        }
        return DeterministicChecks.run({ kind: 'document', text });
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : 'неизвестная ошибка';
}
