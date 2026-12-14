import { createCanvas } from '@napi-rs/canvas';
import {
    PageRasterizerPort,
    type PageAnalysis,
    type RenderedPage,
} from '../domain/ports/page-rasterizer.port';

/** Сторона миниатюры для анализа пустоты и текста: полноразмерный растр не нужен. */
const ANALYSIS_SIDE_PX = 400;

/** Доля пикселей, отличающихся от фона, ниже которой страница считается пустой. */
const BLANK_RATIO = 0.0005;
const BLANK_TOLERANCE = 8;
/** Масштабирование пикселей для оценки однотонности (шаг выборки). */
const SAMPLE_STEP = 2;

interface PdfTextItem {
    str?: string;
    hasEOL?: boolean;
}

interface PdfViewport {
    width: number;
    height: number;
}

interface PdfPage {
    getViewport(params: { scale: number }): PdfViewport;
    render(params: { canvasContext: unknown; viewport: PdfViewport }): { promise: Promise<void> };
    getTextContent(): Promise<{ items: PdfTextItem[] }>;
    cleanup(): void;
}

interface PdfDocument {
    numPages: number;
    getPage(n: number): Promise<PdfPage>;
}

interface PdfLoadingTask {
    promise: Promise<PdfDocument>;
    destroy(): Promise<void>;
}

interface PdfJs {
    getDocument(params: Record<string, unknown>): PdfLoadingTask;
}

async function loadPdfJs(): Promise<PdfJs> {
    return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs;
}

function isNearlyUniform(data: Uint8ClampedArray, width: number, height: number): boolean {
    const bg = [data[0], data[1], data[2], data[3]];
    let different = 0;
    let total = 0;
    for (let y = 0; y < height; y += SAMPLE_STEP) {
        for (let x = 0; x < width; x += SAMPLE_STEP) {
            const i = (y * width + x) * 4;
            total += 1;
            if (
                Math.abs(data[i] - bg[0]) > BLANK_TOLERANCE ||
                Math.abs(data[i + 1] - bg[1]) > BLANK_TOLERANCE ||
                Math.abs(data[i + 2] - bg[2]) > BLANK_TOLERANCE ||
                Math.abs(data[i + 3] - bg[3]) > BLANK_TOLERANCE
            ) {
                different += 1;
            }
        }
    }
    return total === 0 || different / total < BLANK_RATIO;
}

/** Растеризация страниц PDF через pdfjs-dist (legacy-сборка) и @napi-rs/canvas. */
export class PdfJsPageRasterizer extends PageRasterizerPort {
    async pageCount(pdf: Buffer): Promise<number> {
        return this.withDocument(pdf, (doc) => Promise.resolve(doc.numPages));
    }

    async analyze(input: { pdf: Buffer; maxSidePx: number }): Promise<PageAnalysis[]> {
        return this.withDocument(input.pdf, async (doc) => {
            const result: PageAnalysis[] = [];
            for (let number = 1; number <= doc.numPages; number += 1) {
                const page = await doc.getPage(number);
                try {
                    const rendered = await this.renderPage(
                        page,
                        number,
                        Math.min(input.maxSidePx, ANALYSIS_SIDE_PX),
                        false,
                    );
                    result.push({
                        page: rendered.page,
                        text: rendered.text,
                        blank: rendered.blank,
                    });
                } finally {
                    page.cleanup();
                }
            }
            return result;
        });
    }

    async render(input: {
        pdf: Buffer;
        pages: number[];
        maxSidePx: number;
    }): Promise<RenderedPage[]> {
        return this.withDocument(input.pdf, async (doc) => {
            const result: RenderedPage[] = [];
            for (const number of input.pages) {
                if (number < 1 || number > doc.numPages) continue;
                const page = await doc.getPage(number);
                try {
                    result.push(await this.renderPage(page, number, input.maxSidePx, true));
                } finally {
                    page.cleanup();
                }
            }
            return result;
        });
    }

    private async renderPage(
        page: PdfPage,
        number: number,
        maxSidePx: number,
        withImage: boolean,
    ): Promise<RenderedPage> {
        const base = page.getViewport({ scale: 1 });
        const scale = maxSidePx / Math.max(base.width, base.height);
        const viewport = page.getViewport({ scale });
        const width = Math.max(1, Math.floor(viewport.width));
        const height = Math.max(1, Math.floor(viewport.height));
        const canvas = createCanvas(width, height);
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        await page.render({ canvasContext: context, viewport }).promise;
        const blank = isNearlyUniform(
            context.getImageData(0, 0, width, height).data,
            width,
            height,
        );
        const content = await page.getTextContent();
        const text = content.items
            .map((item) => (item.str ?? '') + (item.hasEOL === true ? '\n' : ''))
            .join('')
            .trim();
        return {
            page: number,
            png: withImage ? canvas.toBuffer('image/png') : Buffer.alloc(0),
            text,
            blank,
        };
    }

    private async withDocument<T>(pdf: Buffer, fn: (doc: PdfDocument) => Promise<T>): Promise<T> {
        const pdfjs = await loadPdfJs();
        const task = pdfjs.getDocument({
            data: new Uint8Array(pdf),
            useSystemFonts: true,
            isEvalSupported: false,
            verbosity: 0,
        });
        try {
            return await fn(await task.promise);
        } finally {
            await task.destroy();
        }
    }
}
