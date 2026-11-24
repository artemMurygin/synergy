import JSZip from 'jszip';
import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { EssayFileUnreadableError, EssayFileUnsupportedError } from '../../domain/errors';
import { ZipPdfEssayTextExtractor } from './essay-text-extractor';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

async function docx(withDocument = true): Promise<Buffer> {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    if (withDocument) {
        zip.file(
            'word/document.xml',
            `<w:document ${NS}><w:body><w:p><w:r><w:t>Сочинение про дружбу</w:t></w:r></w:p></w:body></w:document>`,
        );
    } else {
        zip.file('other.xml', '<a/>');
    }
    return zip.generateAsync({ type: 'nodebuffer' });
}

function pdf(): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument();
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => {
            resolve(Buffer.concat(chunks));
        });
        doc.on('error', reject);
        doc.text('An essay about friendship that is long enough to be readable by the extractor.');
        doc.end();
    });
}

const extractor = new ZipPdfEssayTextExtractor();

describe('ZipPdfEssayTextExtractor', () => {
    it('docx -> text + source docx', async () => {
        const r = await extractor.extract({ buffer: await docx(), fileName: 'essay.docx' });
        expect(r).toEqual({ text: 'Сочинение про дружбу', source: 'docx' });
    });

    it('pdf -> text + source pdf', async () => {
        const r = await extractor.extract({ buffer: await pdf(), fileName: 'essay.pdf' });
        expect(r.source).toBe('pdf');
        expect(r.text).toContain('friendship');
    });

    it('zip без word/document.xml -> unsupported', async () => {
        await expect(
            extractor.extract({ buffer: await docx(false), fileName: 'a.docx' }),
        ).rejects.toBeInstanceOf(EssayFileUnsupportedError);
    });

    it('txt -> unsupported', async () => {
        await expect(
            extractor.extract({ buffer: Buffer.from('просто текст'), fileName: 'a.txt' }),
        ).rejects.toBeInstanceOf(EssayFileUnsupportedError);
    });

    it('png -> unsupported', async () => {
        const png = Buffer.from(
            '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
            'hex',
        );
        await expect(extractor.extract({ buffer: png, fileName: 'a.png' })).rejects.toBeInstanceOf(
            EssayFileUnsupportedError,
        );
    });

    it('doc (CFB) -> unsupported', async () => {
        const cfb = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]);
        await expect(extractor.extract({ buffer: cfb, fileName: 'a.doc' })).rejects.toBeInstanceOf(
            EssayFileUnsupportedError,
        );
    });

    it('exe, переименованный в .docx -> unsupported', async () => {
        const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(600)]);
        await expect(
            extractor.extract({ buffer: exe, fileName: 'evil.docx' }),
        ).rejects.toBeInstanceOf(EssayFileUnsupportedError);
    });

    it('битый pdf -> unreadable', async () => {
        await expect(
            extractor.extract({
                buffer: Buffer.from('%PDF-1.4 garbage garbage garbage'),
                fileName: 'a.pdf',
            }),
        ).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    function cfb(streamName?: string): Buffer {
        const parts = [Buffer.from('D0CF11E0A1B11AE1', 'hex'), Buffer.alloc(1024)];
        if (streamName !== undefined)
            parts.push(Buffer.from(streamName, 'utf16le'), Buffer.alloc(512));
        return Buffer.concat(parts);
    }

    it('docx с паролем (CFB с EncryptedPackage) -> unreadable', async () => {
        await expect(
            extractor.extract({ buffer: cfb('EncryptedPackage'), fileName: 'a.docx' }),
        ).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    it('старый .doc (CFB без EncryptedPackage) -> unsupported', async () => {
        await expect(
            extractor.extract({ buffer: cfb('WordDocument'), fileName: 'a.doc' }),
        ).rejects.toBeInstanceOf(EssayFileUnsupportedError);
    });
});
