import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DocBlock } from '../domain/doc-block';
import { DocxWordDocument } from './docx-word-document';

async function part(buffer: Buffer, path: string): Promise<string> {
    const zip = await JSZip.loadAsync(buffer);
    const file = zip.file(path);
    if (file === null) throw new Error(`no ${path}`);
    return file.async('string');
}

const doc = new DocxWordDocument();

describe('DocxWordDocument.create', () => {
    it('creates a valid docx package', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'heading', level: 1, text: 'Отчёт' }),
        ]);

        const zip = await JSZip.loadAsync(buffer);
        expect(zip.file('word/document.xml')).not.toBeNull();
        expect(zip.file('[Content_Types].xml')).not.toBeNull();
    });

    it('writes headings 1-3 with heading styles', async () => {
        const buffer = await doc.create(
            [1, 2, 3].map((level) =>
                DocBlock.of({ type: 'heading', level, text: `H${String(level)}` }),
            ),
        );

        const xml = await part(buffer, 'word/document.xml');
        for (const level of [1, 2, 3]) {
            expect(xml).toMatch(new RegExp(`w:pStyle w:val="Heading${String(level)}"`));
        }
        expect(xml).toContain('H2');
    });

    it('writes bold and italic runs', async () => {
        const buffer = await doc.create([
            DocBlock.of({
                type: 'paragraph',
                runs: [
                    { text: 'жирный', bold: true },
                    { text: 'курсив', italic: true },
                    { text: 'обычный' },
                ],
            }),
        ]);

        const xml = await part(buffer, 'word/document.xml');
        expect(xml).toMatch(/<w:b\/>.*жирный/s);
        expect(xml).toMatch(/<w:i\/>.*курсив/s);
        expect(xml).toContain('обычный');
    });

    it('writes bullet and ordered lists with numbering', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'list', ordered: false, items: ['a', 'b'] }),
            DocBlock.of({ type: 'list', ordered: true, items: ['c', 'd'] }),
        ]);

        const xml = await part(buffer, 'word/document.xml');
        const numbering = await part(buffer, 'word/numbering.xml');
        expect(xml.match(/<w:numPr>/g)).toHaveLength(4);
        expect(numbering).toContain('w:val="bullet"');
        expect(numbering).toContain('w:val="decimal"');
    });

    it('writes a table with a header row marked as header', async () => {
        const buffer = await doc.create([
            DocBlock.of({
                type: 'table',
                header: ['A', 'B', 'C'],
                rows: [
                    ['1', '2', '3'],
                    ['4', '5', '6'],
                    ['7', '8', '9'],
                ],
            }),
        ]);

        const xml = await part(buffer, 'word/document.xml');
        expect(xml.match(/<w:tr[ >]/g)).toHaveLength(4);
        expect(xml.match(/<w:tblHeader/g)).toHaveLength(1);
        expect(xml.indexOf('<w:tblHeader')).toBeLessThan(xml.indexOf('>1<'));
    });

    it('keeps markup-like and formula-like text as data', async () => {
        const evil = '<w:p>=1+1</w:p> & "x"';
        const buffer = await doc.create([
            DocBlock.of({ type: 'paragraph', runs: [{ text: evil }] }),
            DocBlock.of({ type: 'table', header: [evil], rows: [[evil]] }),
        ]);

        const xml = await part(buffer, 'word/document.xml');
        expect(xml).toContain('&lt;w:p&gt;=1+1&lt;/w:p&gt; &amp; &quot;x&quot;');
        expect(xml).not.toContain('<w:p>=1+1');
    });

    it('preserves leading and trailing spaces', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'paragraph', runs: [{ text: ' a ' }] }),
        ]);

        expect(await part(buffer, 'word/document.xml')).toContain('xml:space="preserve"');
    });
});
