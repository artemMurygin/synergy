import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import type { GoogleFile } from '../../domain/google/google-file';
import { DocumentReviewPort } from '../../domain/ports/document-review.port';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleSheetsPort } from '../../domain/ports/google-sheets.port';
import { GoogleSlidesPort } from '../../domain/ports/google-slides.port';
import { ImageResizerPort } from '../../domain/ports/image-resizer.port';
import { PageRasterizerPort, type RenderedPage } from '../../domain/ports/page-rasterizer.port';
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

interface Evidence {
    deterministic: DocumentIssue[];
    totalPages: number;
    selected: number[];
    /** Загружает изображения выбранных страниц (PNG/JPEG); бросает при ошибке рендера. */
    images: () => Promise<{ page: number; png: Buffer }[]>;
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
        private readonly rasterizer: PageRasterizerPort,
        private readonly review: DocumentReviewPort,
        private readonly resizer: ImageResizerPort,
        private readonly ledgers: VerificationLedgers,
        private readonly journal: SlideChangeJournal,
        private readonly settings: VerifyGoogleFileSettings,
    ) {}

    async execute(ctx: AgentRunContext, fileId: string): Promise<string> {
        const file = await this.files.load(ctx, fileId);
        const report = await this.buildReport(ctx, file);
        // Версия берётся из снимка до проверки: правка во время проверки сделает отчёт устаревшим.
        this.ledgers.for(ctx).recordCheck({ fileId: file.id, version: file.version, report });
        return report.toText();
    }

    private async buildReport(ctx: AgentRunContext, file: GoogleFile): Promise<VerificationReport> {
        let evidence: Evidence;
        try {
            evidence = await this.collect(ctx, file);
        } catch (error) {
            return VerificationReport.visualSkipped({
                reason: `не удалось подготовить файл к проверке: ${messageOf(error)}`,
                issues: [],
                totalPages: 0,
            });
        }

        let reviewed: { status: 'accepted' | 'issues'; issues: DocumentIssue[] };
        try {
            const images = await evidence.images();
            reviewed = await this.review.review({ kind: file.kind, images });
        } catch (error) {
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
                const out: { page: number; png: Buffer }[] = [];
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
                                    png: await this.resizer.toJpeg(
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
        const sheetIssues = sheetChecks ? DeterministicChecks.run(sheetChecks) : [];

        let rendered: RenderedPage[];
        let totalPages: number;
        try {
            const pdf = await this.drive.export({ id: file.id, format: 'pdf' });
            totalPages = await this.rasterizer.pageCount(pdf);
            const all = Array.from({ length: totalPages }, (_, i) => i + 1);
            rendered = await this.rasterizer.render({
                pdf,
                pages: all,
                maxSidePx: this.settings.reviewImageMaxSidePx,
            });
        } catch (error) {
            // Ошибка рендера не отменяет проверок по данным: визуальная часть будет пропущена.
            return {
                deterministic: sheetIssues,
                totalPages: 0,
                selected: [],
                images: () => Promise.reject(error instanceof Error ? error : new Error('ошибка рендера')),
            };
        }
        const pageIssues = DeterministicChecks.run({
            kind: file.kind,
            pages: rendered.map((p) => ({ number: p.page, text: p.text, nearlyBlank: p.blank })),
            text: file.kind === 'document' ? rendered.map((p) => p.text).join('\n') : '',
        });
        const selected = PageSelection.pick(totalPages, [], this.settings.reviewMaxPages);
        const chosen = new Set(selected);
        return {
            deterministic: [...sheetIssues, ...pageIssues],
            totalPages,
            selected,
            images: async () =>
                Promise.all(
                    rendered
                        .filter((p) => chosen.has(p.page))
                        .map(async (p) => ({
                            page: p.page,
                            png: await this.resizer.toJpeg(p.png, this.settings.reviewImageMaxSidePx),
                        })),
                ),
        };
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : 'неизвестная ошибка';
}
