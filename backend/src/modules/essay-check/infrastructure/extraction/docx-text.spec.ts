import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { EssayFileUnreadableError } from '../../domain/errors';
import { extractDocxText } from './docx-text';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

async function buildDocx(body: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    zip.file(
        'word/document.xml',
        `<?xml version="1.0"?><w:document ${NS}><w:body>${body}</w:body></w:document>`,
    );
    return zip.generateAsync({ type: 'nodebuffer' });
}

describe('extractDocxText', () => {
    it('абзацы w:p дают строки, кириллица сохраняется', async () => {
        const buf = await buildDocx(
            '<w:p><w:r><w:t>Первый абзац</w:t></w:r></w:p><w:p><w:r><w:t>Второй</w:t></w:r><w:r><w:t xml:space="preserve"> абзац</w:t></w:r></w:p>',
        );
        expect(await extractDocxText(buf)).toBe('Первый абзац\nВторой абзац');
    });

    it('w:tab становится пробелом, w:br переводом строки', async () => {
        const buf = await buildDocx(
            '<w:p><w:r><w:t>а</w:t><w:tab/><w:t>б</w:t><w:br/><w:t>в</w:t></w:r></w:p>',
        );
        expect(await extractDocxText(buf)).toBe('а б\nв');
    });

    it('декодирует XML-сущности', async () => {
        const buf = await buildDocx('<w:p><w:r><w:t>Тom &amp; Jerry &lt;3</w:t></w:r></w:p>');
        expect(await extractDocxText(buf)).toBe('Тom & Jerry <3');
    });

    it('битый zip -> EssayFileUnreadableError', async () => {
        await expect(
            extractDocxText(Buffer.from('PK\x03\x04 not a zip at all')),
        ).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    it('zip без word/document.xml -> EssayFileUnreadableError', async () => {
        const zip = new JSZip();
        zip.file('a.txt', 'x');
        const buf = await zip.generateAsync({ type: 'nodebuffer' });
        await expect(extractDocxText(buf)).rejects.toBeInstanceOf(EssayFileUnreadableError);
    });

    it('распакованный word/document.xml сверх лимита -> EssayFileUnreadableError', async () => {
        const docx = await buildDocx(`<w:p><w:r><w:t>${'a'.repeat(5000)}</w:t></w:r></w:p>`);
        await expect(extractDocxText(docx, 1000)).rejects.toBeInstanceOf(EssayFileUnreadableError);
        await expect(extractDocxText(docx)).resolves.toHaveLength(5000);
    });
});
