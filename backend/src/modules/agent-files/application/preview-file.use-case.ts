import { Injectable } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import type { ExecutionSlots } from '../domain/execution-slots';
import type { OfficeEnginePort, RenderedPage } from '../domain/ports/office-engine.port';
import type { VisionPort } from '../domain/ports/vision.port';
import type { PagePreview, PreviewReport } from '../domain/preview-report';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import type { WorkspaceFactory } from './workspace-factory';

const LAYOUT_QUESTION =
    'Опиши вёрстку страницы: расположение блоков, таблицы и их границы, выравнивание, ' +
    'обрезанный или налезающий текст, пустые области, шрифты и заголовки.';

/** Просмотр отрисованного документа: текст страниц и (при vision) описание их вёрстки. */
@Injectable()
export class PreviewFileUseCase {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly slots: ExecutionSlots,
        private readonly engine: OfficeEnginePort,
        private readonly vision: VisionPort | null,
        private readonly maxPages: number,
        private readonly queueWaitSec: number,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(PreviewFileUseCase.name);
    }

    async execute(
        ctx: AgentRunContext,
        file: string,
        pages?: number[],
        question?: string,
    ): Promise<PreviewReport> {
        const name = WorkspaceFileName.of(file);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(name)) {
            throw new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден');
        }
        const workspaceId = this.factory.workspaceIdOf(ctx);
        const notes: string[] = [];
        const wanted = this.pickPages(pages, notes);

        const release = await this.slots.acquire(this.queueWaitSec * 1000);
        let pageCount = 0;
        const rendered: RenderedPage[] = [];
        try {
            for (const run of contiguousRuns(wanted)) {
                if (pageCount > 0 && run.from > pageCount) {
                    notes.push(...outOfRange(run, pageCount));
                    continue;
                }
                const result = await this.engine.render(workspaceId, name, run);
                pageCount = result.pageCount;
                for (const page of result.pages) {
                    if (page.page >= run.from && page.page <= run.to) rendered.push(page);
                }
                if (run.to > pageCount)
                    notes.push(...outOfRange({ from: run.from, to: run.to }, pageCount));
            }
        } finally {
            release();
        }

        const previews = await Promise.all(
            rendered.map((page) => this.describe(page, question, notes)),
        );
        this.logger.info(
            { pageCount, pages: previews.length, vision: this.vision !== null },
            'File previewed',
        );
        return { pageCount, pages: previews, visionAvailable: this.vision !== null, notes };
    }

    private pickPages(pages: number[] | undefined, notes: string[]): number[] {
        if (pages === undefined || pages.length === 0) {
            return Array.from({ length: this.maxPages }, (_, i) => i + 1);
        }
        const valid = [...new Set(pages.filter((p) => Number.isInteger(p) && p >= 1))].sort(
            (a, b) => a - b,
        );
        const dropped = pages.filter((p) => !Number.isInteger(p) || p < 1);
        if (dropped.length > 0) {
            notes.push(`Некорректные номера страниц отброшены: ${dropped.join(', ')}`);
        }
        if (valid.length > this.maxPages) {
            notes.push(`Показаны только первые ${String(this.maxPages)} страниц из запрошенных`);
        }
        return valid.slice(0, this.maxPages);
    }

    private async describe(
        page: RenderedPage,
        question: string | undefined,
        notes: string[],
    ): Promise<PagePreview> {
        if (this.vision === null) return { page: page.page, description: null, text: page.text };
        const prompt =
            question === undefined ? LAYOUT_QUESTION : `${LAYOUT_QUESTION}\nВопрос: ${question}`;
        try {
            const described = await this.vision.describe(
                { data: page.png, mediaType: 'image/png' },
                prompt,
            );
            return { page: page.page, description: described.text, text: page.text };
        } catch (error) {
            this.logger.warn({ page: page.page, err: error }, 'Page vision failed');
            notes.push(`Не удалось описать страницу ${String(page.page)}: показан только текст`);
            return { page: page.page, description: null, text: page.text };
        }
    }
}

function contiguousRuns(pages: readonly number[]): { from: number; to: number }[] {
    const runs: { from: number; to: number }[] = [];
    for (const page of pages) {
        const last = runs.at(-1);
        if (last !== undefined && last.to + 1 === page) last.to = page;
        else runs.push({ from: page, to: page });
    }
    return runs;
}

function outOfRange(run: { from: number; to: number }, pageCount: number): string[] {
    const missing: number[] = [];
    for (let page = Math.max(run.from, pageCount + 1); page <= run.to; page += 1)
        missing.push(page);
    return missing.length === 0
        ? []
        : [
              `Страницы вне документа отброшены (всего страниц: ${String(pageCount)}): ${missing.join(', ')}`,
          ];
}
