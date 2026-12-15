import JSZip from 'jszip';
import { DocBlock } from '../../domain/doc-block';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export const STYLES_XML =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}">` +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>' +
    '</w:styles>';

export const NUMBERING_XML =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">` +
    '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>' +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';

export const HEADER_XML =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="${W}">` +
    '<w:p><w:r><w:t>Колонтитул договора</w:t></w:r></w:p></w:hdr>';

const run = (text: string, props = ''): string =>
    `<w:r>${props === '' ? '' : `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;

const cell = (text: string, tcPr = ''): string =>
    `<w:tc><w:tcPr>${tcPr}</w:tcPr><w:p>${run(text)}</w:p></w:tc>`;

/**
 * Абзацы договора (номера как в docx_read):
 * 1 заголовок, 2 пункт нумерованного списка с разным оформлением, 3 «Заказчик» из двух фрагментов,
 * 4 поле PAGE, 5 две «ООО «Альфа»», 6 абзац с разрывом раздела; таблицы: 1 (2x2), 2 (объединённая ячейка).
 */
export const CONTRACT_BODY =
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' +
    run('Договор поставки') +
    '</w:p>' +
    '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:jc w:val="both"/></w:pPr>' +
    run('Оплата', '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/>') +
    run(' в течение 30 дней', '<w:i/>') +
    '</w:p>' +
    '<w:p>' +
    run('Заказчик: ООО «Аль') +
    run('фа»', '<w:b/>') +
    '</w:p>' +
    `<w:p><w:fldSimple w:instr="MERGEFIELD name">${run('ООО «Альфа»')}${run(' стр. 7')}</w:fldSimple></w:p>` +
    `<w:p>${run('ООО «Альфа» и ООО «Альфа»')}</w:p>` +
    '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>' +
    `<w:tr>${cell('Товар')}${cell('Цена')}</w:tr>` +
    `<w:tr>${cell('Стул')}${cell('100')}</w:tr></w:tbl>` +
    '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>' +
    `<w:tr>${cell('Итого', '<w:gridSpan w:val="2"/>')}${cell('Сумма')}</w:tr>` +
    `<w:tr>${cell('a')}${cell('b')}${cell('c')}</w:tr></w:tbl>` +
    `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rId2"/></w:sectPr></w:pPr>${run('Конец раздела')}</w:p>` +
    '<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';

/** Вручную заданный docx со стилями, нумерацией и колонтитулом. */
export async function buildContractDocx(body: string = CONTRACT_BODY): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(
        '[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
            '<Default Extension="xml" ContentType="application/xml"/></Types>',
    );
    zip.file(
        '_rels/.rels',
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            `<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    );
    zip.file(
        'word/_rels/document.xml.rels',
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            `<Relationship Id="rId2" Type="${R}/header" Target="header1.xml"/>` +
            `<Relationship Id="rId3" Type="${R}/styles" Target="styles.xml"/>` +
            `<Relationship Id="rId4" Type="${R}/numbering" Target="numbering.xml"/></Relationships>`,
    );
    zip.file(
        'word/document.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`,
    );
    zip.file('word/styles.xml', STYLES_XML);
    zip.file('word/numbering.xml', NUMBERING_XML);
    zip.file('word/header1.xml', HEADER_XML);
    return zip.generateAsync({ type: 'nodebuffer' });
}

/** docx, собранный библиотекой `docx` (заголовок, абзац с оформлением, список, таблица). */
export function buildLibraryDocx(): Promise<Buffer> {
    return new DocxWordDocument().create([
        DocBlock.of({ type: 'heading', level: 1, text: 'Отчёт' }),
        DocBlock.of({
            type: 'paragraph',
            runs: [{ text: 'Жирный', bold: true }, { text: ' и обычный' }],
        }),
        DocBlock.of({ type: 'list', ordered: true, items: ['Первый', 'Второй'] }),
        DocBlock.of({ type: 'table', header: ['A', 'B'], rows: [['1', '2']] }),
    ]);
}

export async function partOf(docx: Buffer, path: string): Promise<string> {
    const file = (await JSZip.loadAsync(docx)).file(path);
    if (file === null) throw new Error(`нет части ${path}`);
    return file.async('string');
}
