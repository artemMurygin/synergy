import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { NS, OoxmlDom } from '../../infrastructure/ooxml-dom';

const DOCUMENT =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    `<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:body>` +
    '<w:p w14:paraId="1A" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml">' +
    '<w:r><w:t xml:space="preserve"> Привет &amp; &lt;мир&gt; </w:t></w:r></w:p>' +
    '</w:body></w:document>';
const STYLES = `<w:styles xmlns:w="${NS.w}"><w:style w:styleId="Normal"/></w:styles>`;

async function archive(parts: Record<string, string>): Promise<Buffer> {
    const zip = new JSZip();
    for (const [path, xml] of Object.entries(parts)) zip.file(path, xml);
    return zip.generateAsync({ type: 'nodebuffer' });
}

const codeOf = async (promise: Promise<unknown>): Promise<unknown> => {
    const error = await promise.catch((e: unknown) => e);
    return error instanceof WorkspaceError ? error.code : error;
};

describe('OoxmlDom', () => {
    it('keeps text and attributes when a part is parsed and serialized without edits', async () => {
        const source = await archive({ 'word/document.xml': DOCUMENT });
        const dom = await OoxmlDom.open(source);

        const document = await dom.part('word/document.xml');
        dom.touch('word/document.xml');
        const saved = await OoxmlDom.open(await dom.save());
        const reread = await saved.part('word/document.xml');

        const text = OoxmlDom.children(
            OoxmlDom.children(OoxmlDom.root(reread), 'w', 'body')[0],
            'w',
            'p',
        )[0];
        expect(text.getAttribute('w14:paraId')).toBe('1A');
        expect(text.textContent).toBe(' Привет & <мир> ');
        const t = text.getElementsByTagNameNS(NS.w, 't')[0];
        expect(t.getAttribute('xml:space')).toBe('preserve');
        expect(OoxmlDom.root(document).namespaceURI).toBe(NS.w);
    });

    it('leaves untouched parts byte for byte', async () => {
        const binary = Buffer.from([0, 1, 2, 3, 250, 251, 252]);
        const zip = new JSZip();
        zip.file('word/document.xml', DOCUMENT);
        zip.file('word/styles.xml', STYLES);
        zip.file('word/media/image1.png', binary);
        const dom = await OoxmlDom.open(await zip.generateAsync({ type: 'nodebuffer' }));

        await dom.part('word/document.xml');
        dom.touch('word/document.xml');
        const out = await JSZip.loadAsync(await dom.save());

        expect(await out.file('word/styles.xml')?.async('string')).toBe(STYLES);
        expect(await out.file('word/media/image1.png')?.async('nodebuffer')).toEqual(binary);
    });

    it('does not rewrite a part that was only read', async () => {
        const dom = await OoxmlDom.open(await archive({ 'word/document.xml': DOCUMENT }));

        await dom.part('word/document.xml');
        const out = await JSZip.loadAsync(await dom.save());

        expect(await out.file('word/document.xml')?.async('string')).toBe(DOCUMENT);
    });

    it('rejects broken xml as a corrupted file', async () => {
        const dom = await OoxmlDom.open(await archive({ 'word/document.xml': '<w:p><w:r>oops' }));

        const error = await dom.part('word/document.xml').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.Corrupted);
        expect((error as Error).message).toMatch(/повреждён/);
    });

    it('rejects something that is not a zip as a corrupted file', async () => {
        expect(await codeOf(OoxmlDom.open(Buffer.from('definitely not a zip')))).toBe(
            WorkspaceErrorCode.Corrupted,
        );
    });

    it('rejects a password-protected OLE container', async () => {
        const ole = Buffer.concat([
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
            Buffer.alloc(64),
        ]);

        expect(await codeOf(OoxmlDom.open(ole))).toBe(WorkspaceErrorCode.PasswordProtected);
    });

    it('reports a missing part with hasPart and part returns undefined-safe error', async () => {
        const dom = await OoxmlDom.open(await archive({ 'word/document.xml': DOCUMENT }));

        expect(dom.hasPart('word/document.xml')).toBe(true);
        expect(dom.hasPart('word/numbering.xml')).toBe(false);
        expect(await codeOf(dom.part('word/numbering.xml'))).toBe(WorkspaceErrorCode.Corrupted);
    });

    it('helpers select children by namespace and read namespaced attributes', async () => {
        const dom = await OoxmlDom.open(
            await archive({
                'word/document.xml':
                    `<w:document xmlns:w="${NS.w}"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>` +
                    '<w:r><w:t>a</w:t></w:r></w:p><w:tbl/></w:body></w:document>',
            }),
        );
        const body = OoxmlDom.children(
            OoxmlDom.root(await dom.part('word/document.xml')),
            'w',
            'body',
        )[0];

        expect(OoxmlDom.children(body).map((e) => e.localName)).toEqual(['p', 'tbl']);
        expect(OoxmlDom.children(body, 'w', 'tbl')).toHaveLength(1);
        expect(OoxmlDom.children(body, 'a', 'tbl')).toHaveLength(0);
        const [paragraph] = OoxmlDom.children(body, 'w', 'p');
        const [properties] = OoxmlDom.children(paragraph, 'w', 'pPr');
        const [pStyle] = OoxmlDom.children(properties, 'w', 'pStyle');
        expect(OoxmlDom.attr(pStyle, 'w', 'val')).toBe('Heading1');
        expect(OoxmlDom.attr(pStyle, 'w', 'missing')).toBeUndefined();
    });
});
