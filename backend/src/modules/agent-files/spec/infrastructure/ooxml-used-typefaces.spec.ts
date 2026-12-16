import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { OoxmlUsedTypefaces } from '../../infrastructure/ooxml-used-typefaces';

async function archive(path: string, xml: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(path, xml);
    return zip.generateAsync({ type: 'nodebuffer' });
}

describe('OoxmlUsedTypefaces', () => {
    const reader = new OoxmlUsedTypefaces();

    it('читает шрифты docx из w:rFonts', async () => {
        const file = await archive(
            'word/document.xml',
            '<w:document xmlns:w="w"><w:rPr><w:rFonts w:ascii="Onest SemiBold" w:hAnsi="Onest SemiBold"/></w:rPr></w:document>',
        );
        expect(await reader.list({ file, kind: 'document' })).toEqual(['Onest SemiBold']);
    });

    it('читает шрифты pptx из a:latin', async () => {
        const file = await archive(
            'ppt/slides/slide1.xml',
            '<p:sld xmlns:a="a" xmlns:p="p"><a:rPr><a:latin typeface="Raleway"/></a:rPr></p:sld>',
        );
        expect(await reader.list({ file, kind: 'presentation' })).toEqual(['Raleway']);
    });

    it('читает шрифты xlsx из styles.xml', async () => {
        const file = await archive(
            'xl/styles.xml',
            '<styleSheet><fonts count="1"><font><name val="Onest"/></font></fonts></styleSheet>',
        );
        expect(await reader.list({ file, kind: 'spreadsheet' })).toEqual(['Onest']);
    });

    it('не архив: пустой список', async () => {
        expect(
            await reader.list({
                file: Buffer.from('FILE'),
                kind: 'document',
            }),
        ).toEqual([]);
    });
});
