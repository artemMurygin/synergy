import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, Packer, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExcelJsSpreadsheet } from '../../../infrastructure/exceljs-spreadsheet';
import { DocumentRenderer } from '../../../infrastructure/libreoffice/document-renderer';
import { RenderSemaphore } from '../../../infrastructure/libreoffice/render-semaphore';
import { PdfJsPageRasterizer } from '../../../infrastructure/pdfjs-page-rasterizer';

function findSoffice(): string | null {
    const configured = process.env.LIBREOFFICE_PATH;
    if (configured !== undefined && configured !== '')
        return existsSync(configured) ? configured : null;
    const probe = spawnSync('soffice', ['--version'], { stdio: 'ignore' });
    return probe.error || probe.status !== 0 ? null : 'soffice';
}

const soffice = findSoffice();

const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Минимальный pptx из N слайдов с одним текстом на каждом. */
async function buildPptx(slides: number): Promise<Buffer> {
    const zip = new JSZip();
    const nums = Array.from({ length: slides }, (_, i) => i + 1);
    zip.file(
        '[Content_Types].xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${nums.map((n) => `<Override PartName="/ppt/slides/slide${String(n)}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`,
    );
    zip.file(
        '_rels/.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`,
    );
    zip.file(
        'ppt/presentation.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${nums.map((n) => `<p:sldId id="${String(255 + n)}" r:id="rId${String(n + 1)}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    );
    zip.file(
        'ppt/_rels/presentation.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>${nums.map((n) => `<Relationship Id="rId${String(n + 1)}" Type="${REL}/slide" Target="slides/slide${String(n)}.xml"/>`).join('')}</Relationships>`,
    );
    const tree = `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>`;
    zip.file(
        'ppt/slideMasters/slideMaster1.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">${tree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    );
    zip.file(
        'ppt/slideMasters/_rels/slideMaster1.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>`,
    );
    zip.file(
        'ppt/slideLayouts/slideLayout1.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" type="blank">${tree}</p:sldLayout>`,
    );
    zip.file(
        'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`,
    );
    zip.file(
        'ppt/theme/theme1.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="${NS_A}" name="T"><a:themeElements><a:clrScheme name="c"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="333333"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="f"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="s"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
    );
    for (const n of nums) {
        zip.file(
            `ppt/slides/slide${String(n)}.xml`,
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="6000000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="3200"/><a:t>Slide ${String(n)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
        );
        zip.file(
            `ppt/slides/_rels/slide${String(n)}.xml.rels`,
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`,
        );
    }
    return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildXlsxWithError(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Лист1');
    ws.getCell('A1').value = 1;
    ws.getCell('B1').value = { formula: '1/0' };
    return Buffer.from(await wb.xlsx.writeBuffer());
}

/** docx с макросом: добавлена часть vbaProject.bin (содержимое-заглушка), конвертация не должна падать. */
async function buildDocxWithMacro(): Promise<Buffer> {
    const base = await Packer.toBuffer(
        new Document({ sections: [{ children: [new Paragraph('Документ с макросом')] }] }),
    );
    const zip = await JSZip.loadAsync(base);
    zip.file('word/vbaProject.bin', Buffer.from('not-a-real-vba-project'));
    return zip.generateAsync({ type: 'nodebuffer' });
}

describe.skipIf(soffice === null)('DocumentRenderer + настоящий LibreOffice', () => {
    let workDir: string;
    let renderer: DocumentRenderer;
    const rasterizer = new PdfJsPageRasterizer();

    beforeEach(async () => {
        workDir = await mkdtemp(join(tmpdir(), 'renderer-it-'));
        renderer = new DocumentRenderer({
            executable: soffice ?? 'soffice',
            semaphore: new RenderSemaphore(2),
            timeoutMs: 120_000,
        });
    });
    afterEach(async () => {
        await rm(workDir, { recursive: true, force: true });
    });

    it('xlsx с =1/0: PDF и пересчитанная копия с #DIV/0!', async () => {
        const result = await renderer.render({
            file: await buildXlsxWithError(),
            fileName: 'ошибка.xlsx',
            kind: 'spreadsheet',
            workDir,
        });
        expect(result.pdf.subarray(0, 4).toString()).toBe('%PDF');
        if (result.recalculatedXlsx === undefined) throw new Error('нет пересчитанной копии');
        const cells = await new ExcelJsSpreadsheet().cellValues(result.recalculatedXlsx);
        expect(cells).toContainEqual({ sheet: 'Лист1', address: 'B1', value: '#DIV/0!' });
        expect(await readdir(workDir)).toEqual([]);
    }, 130_000);

    it('pptx из трёх слайдов: PDF из трёх страниц', async () => {
        const result = await renderer.render({
            file: await buildPptx(3),
            fileName: 'deck.pptx',
            kind: 'presentation',
            workDir,
        });
        expect(await rasterizer.pageCount(result.pdf)).toBe(3);
    }, 130_000);

    it('docx с макросом конвертируется без выполнения макроса', async () => {
        const result = await renderer.render({
            file: await buildDocxWithMacro(),
            fileName: 'macro.docx',
            kind: 'document',
            workDir,
        });
        expect(result.pdf.subarray(0, 4).toString()).toBe('%PDF');
        expect(await rasterizer.pageCount(result.pdf)).toBeGreaterThanOrEqual(1);
    }, 130_000);

    it('две конвертации параллельно не мешают друг другу', async () => {
        const [a, b] = await Promise.all([
            renderer.render({
                file: await buildPptx(2),
                fileName: 'a.pptx',
                kind: 'presentation',
                workDir,
            }),
            renderer.render({
                file: await buildPptx(4),
                fileName: 'b.pptx',
                kind: 'presentation',
                workDir,
            }),
        ]);
        expect(await rasterizer.pageCount(a.pdf)).toBe(2);
        expect(await rasterizer.pageCount(b.pdf)).toBe(4);
        expect(await readdir(workDir)).toEqual([]);
    }, 130_000);
});
