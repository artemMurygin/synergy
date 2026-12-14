import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { PdfJsPageRasterizer } from '../../infrastructure/pdfjs-page-rasterizer';

function buildPdf(): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: 'A4' });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => {
            resolve(Buffer.concat(chunks));
        });
        doc.on('error', reject);
        doc.fontSize(40).text('Hello Rasterizer', 50, 50);
        doc.rect(50, 200, 300, 200).fill('#cc0000');
        doc.addPage();
        doc.end();
    });
}

describe('PdfJsPageRasterizer', () => {
    let pdf: Buffer;
    const rasterizer = new PdfJsPageRasterizer();

    beforeAll(async () => {
        pdf = await buildPdf();
    });

    it('counts pages', async () => {
        expect(await rasterizer.pageCount(pdf)).toBe(2);
    });

    it('renders selected pages to PNG with the long side within maxSidePx', async () => {
        const pages = await rasterizer.render({ pdf, pages: [1], maxSidePx: 400 });

        expect(pages).toHaveLength(1);
        expect(pages[0].page).toBe(1);
        const meta = await sharp(pages[0].png).metadata();
        expect(meta.format).toBe('png');
        const longSide = Math.max(meta.width, meta.height);
        expect(longSide).toBeLessThanOrEqual(400);
        expect(longSide).toBeGreaterThan(300);
    });

    it('returns page text', async () => {
        const [page] = await rasterizer.render({ pdf, pages: [1], maxSidePx: 300 });

        expect(page.text).toContain('Hello Rasterizer');
    });

    it('flags a blank page as nearly uniform and a drawn page as not', async () => {
        const pages = await rasterizer.render({ pdf, pages: [1, 2], maxSidePx: 300 });

        expect(pages.find((p) => p.page === 1)?.blank).toBe(false);
        const second = pages.find((p) => p.page === 2);
        expect(second?.blank).toBe(true);
        expect(second?.text.trim()).toBe('');
    });

    it('analyze: текст и пустота всех страниц без изображений', async () => {
        const pages = await rasterizer.analyze({ pdf, maxSidePx: 1600 });

        expect(pages.map((p) => p.page)).toEqual([1, 2]);
        expect(pages[0].text).toContain('Hello Rasterizer');
        expect(pages[0].blank).toBe(false);
        expect(pages[1].blank).toBe(true);
        expect(pages[0]).not.toHaveProperty('png');
    });
});
