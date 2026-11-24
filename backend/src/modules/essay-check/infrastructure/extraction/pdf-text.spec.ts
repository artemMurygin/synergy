import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { EssayFileUnreadableError } from '../../domain/errors';
import { extractPdfText } from './pdf-text';

function buildPdf(pages: string[]): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument();
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => {
            resolve(Buffer.concat(chunks));
        });
        doc.on('error', reject);
        pages.forEach((text, i) => {
            if (i > 0) doc.addPage();
            if (text) doc.text(text);
        });
        doc.end();
    });
}

const LONG = 'The quick brown fox jumps over the lazy dog and keeps running far away.';

describe('extractPdfText', () => {
    it('возвращает текст по страницам', async () => {
        const buf = await buildPdf([`First page. ${LONG}`, `Second page. ${LONG}`]);
        const text = await extractPdfText(buf);
        expect(text).toContain('First page.');
        expect(text).toContain('Second page.');
        expect(text.indexOf('First')).toBeLessThan(text.indexOf('Second'));
    });

    it('пустой текст (скан) -> EssayFileUnreadableError', async () => {
        const buf = await buildPdf(['', '']);
        await expect(extractPdfText(buf)).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    it('в среднем меньше 20 символов на страницу -> EssayFileUnreadableError', async () => {
        const buf = await buildPdf(['abc', 'def', 'ghi']);
        await expect(extractPdfText(buf)).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    it('невалидный PDF (InvalidPDFException) -> EssayFileUnreadableError', async () => {
        await expect(
            extractPdfText(Buffer.from('%PDF-1.4 garbage garbage')),
        ).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });
});
