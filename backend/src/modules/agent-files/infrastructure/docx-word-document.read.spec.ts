import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DocBlock } from '../domain/doc-block';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { DocxWordDocument } from './docx-word-document';

const doc = new DocxWordDocument();

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

async function handmade(bodyXml: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(
        'word/document.xml',
        `<?xml version="1.0"?><w:document ${W}><w:body>${bodyXml}</w:body></w:document>`,
    );
    return zip.generateAsync({ type: 'nodebuffer' });
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('DocxWordDocument.read', () => {
    it('reads back what create wrote: heading, paragraphs, table in document order', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'heading', level: 2, text: 'Итоги' }),
            DocBlock.of({
                type: 'paragraph',
                runs: [
                    { text: 'жирный', bold: true },
                    { text: ' и ' },
                    { text: 'курсив', italic: true },
                ],
            }),
            DocBlock.of({
                type: 'table',
                header: ['A', 'B'],
                rows: [
                    ['1', '2'],
                    ['3', '4'],
                ],
            }),
            DocBlock.of({ type: 'paragraph', runs: [{ text: 'конец' }] }),
        ]);

        const result = await doc.read(buffer);

        expect(result).toEqual({
            skippedImages: 0,
            blocks: [
                { type: 'heading', level: 2, text: 'Итоги' },
                {
                    type: 'paragraph',
                    runs: [
                        { text: 'жирный', bold: true, italic: false },
                        { text: ' и ', bold: false, italic: false },
                        { text: 'курсив', bold: false, italic: true },
                    ],
                },
                {
                    type: 'table',
                    header: ['A', 'B'],
                    rows: [
                        ['1', '2'],
                        ['3', '4'],
                    ],
                },
                { type: 'paragraph', runs: [{ text: 'конец', bold: false, italic: false }] },
            ],
        });
    });

    it('reads bullet and ordered lists as separate list blocks', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'list', ordered: false, items: ['a', 'b'] }),
            DocBlock.of({ type: 'list', ordered: true, items: ['c', 'd'] }),
            DocBlock.of({ type: 'list', ordered: true, items: ['e'] }),
        ]);

        const { blocks } = await doc.read(buffer);

        expect(blocks).toEqual([
            { type: 'list', ordered: false, items: ['a', 'b'] },
            { type: 'list', ordered: true, items: ['c', 'd'] },
            { type: 'list', ordered: true, items: ['e'] },
        ]);
    });

    it('decodes entities and keeps markup-like text as text', async () => {
        const text = '<b>=1+1</b> & "x"';
        const buffer = await doc.create([DocBlock.of({ type: 'paragraph', runs: [{ text }] })]);

        const { blocks } = await doc.read(buffer);

        expect(blocks).toEqual([
            { type: 'paragraph', runs: [{ text, bold: false, italic: false }] },
        ]);
    });

    it('maps Word heading styles and skips empty paragraphs', async () => {
        const buffer = await handmade(
            '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Один</w:t></w:r></w:p>' +
                '<w:p/>' +
                '<w:p><w:pPr><w:pStyle w:val="Heading5"/></w:pPr><w:r><w:t>Пять</w:t></w:r></w:p>',
        );

        const { blocks } = await doc.read(buffer);

        expect(blocks).toEqual([
            { type: 'heading', level: 1, text: 'Один' },
            { type: 'heading', level: 3, text: 'Пять' },
        ]);
    });

    it('skips drawings and reports how many', async () => {
        const buffer = await handmade(
            '<w:p><w:r><w:t>до</w:t></w:r><w:r><w:drawing/></w:r></w:p>' +
                '<w:p><w:r><w:drawing/></w:r></w:p>' +
                '<w:p><w:r><w:t>после</w:t></w:r></w:p>',
        );

        const result = await doc.read(buffer);

        expect(result.skippedImages).toBe(2);
        expect(result.blocks).toHaveLength(2);
    });

    it('limits the response and returns nextOffset, then continues from it', async () => {
        const buffer = await doc.create(
            ['a'.repeat(50), 'b'.repeat(50), 'c'.repeat(50)].map((text) =>
                DocBlock.of({ type: 'paragraph', runs: [{ text }] }),
            ),
        );

        const first = await doc.read(buffer, 0, 80);
        expect(first.blocks).toHaveLength(1);
        expect(first.nextOffset).toBe(1);

        const second = await doc.read(buffer, first.nextOffset, 120);
        expect(second.blocks).toHaveLength(2);
        expect(second.nextOffset).toBeUndefined();
    });

    it('always returns at least one block even if it exceeds the limit', async () => {
        const buffer = await doc.create([
            DocBlock.of({ type: 'paragraph', runs: [{ text: 'x'.repeat(100) }] }),
        ]);

        const result = await doc.read(buffer, 0, 10);

        expect(result.blocks).toHaveLength(1);
        expect(result.nextOffset).toBeUndefined();
    });

    it('returns no blocks for an offset past the end', async () => {
        const buffer = await doc.create([DocBlock.of({ type: 'heading', level: 1, text: 'a' })]);

        expect(await doc.read(buffer, 5)).toEqual({ blocks: [], skippedImages: 0 });
    });

    it('rejects a corrupted file as CORRUPTED', async () => {
        expect(await codeOf(doc.read(Buffer.from('definitely not a zip')))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
    });

    it('rejects broken document xml as CORRUPTED', async () => {
        const buffer = await handmade('<w:p><w:r><w:t>oops');

        expect(await codeOf(doc.read(buffer))).toBe(WorkspaceErrorCode.Corrupted);
    });

    it('rejects a zip that is not a docx as NOT_DOCX', async () => {
        const zip = new JSZip();
        zip.file('xl/workbook.xml', '<workbook/>');

        expect(await codeOf(doc.read(await zip.generateAsync({ type: 'nodebuffer' })))).toBe(
            WorkspaceErrorCode.NotDocx,
        );
    });

    it('rejects a password-protected (OLE container) file as PASSWORD_PROTECTED', async () => {
        const ole = Buffer.concat([
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
            Buffer.alloc(64),
        ]);

        expect(await codeOf(doc.read(ole))).toBe(WorkspaceErrorCode.PasswordProtected);
    });

    it('error messages are understandable for the agent', async () => {
        const error = await doc.read(Buffer.from('nope')).catch((e: unknown) => e);

        expect((error as Error).message).toMatch(/повреждён/);
    });
});
