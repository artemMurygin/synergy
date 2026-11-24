import {
    Document,
    HeadingLevel,
    LevelFormat,
    Packer,
    Paragraph,
    Table,
    TableRow,
    TableCell,
    TextRun,
    WidthType,
    type FileChild,
} from 'docx';
import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import type { DocBlock } from '../domain/doc-block';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { childElements, firstChild, parseXml, type XmlElement } from './ooxml-xml';
import type { DocReadResult } from '../domain/ports/word-document.port';
import { WordDocumentPort } from '../domain/ports/word-document.port';
import { assertZipWithinLimits } from './zip-guard';

const HEADINGS = {
    1: HeadingLevel.HEADING_1,
    2: HeadingLevel.HEADING_2,
    3: HeadingLevel.HEADING_3,
} as const;

const DEFAULT_READ_CHARS = 8000;
/** Защита от «zip-бомбы»: распакованный document.xml не больше этого размера. */
const MAX_XML_BYTES = 50 * 1024 * 1024;
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const BULLET_REF = 'bullet-list';
const ORDERED_REF = 'ordered-list';

/* eslint-disable @typescript-eslint/no-deprecated -- bold/italics в TextRun штатные, предупреждение ложное */
/** docx: создание на библиотеке `docx` (текст идёт в TextRun как данные), чтение — разбор XML. */
@Injectable()
export class DocxWordDocument extends WordDocumentPort {
    async create(blocks: readonly DocBlock[]): Promise<Buffer> {
        let orderedInstance = 0;
        const children: FileChild[] = [];
        for (const block of blocks) {
            switch (block.type) {
                case 'heading':
                    children.push(
                        new Paragraph({
                            heading: HEADINGS[block.level],
                            children: [new TextRun({ text: block.text })],
                        }),
                    );
                    break;
                case 'paragraph':
                    children.push(
                        new Paragraph({
                            children: block.runs.map(
                                (run) =>
                                    new TextRun({
                                        text: run.text,
                                        bold: run.bold || undefined,
                                        italics: run.italic || undefined,
                                    }),
                            ),
                        }),
                    );
                    break;
                case 'list': {
                    // Каждый нумерованный список начинает счёт заново (свой instance).
                    const instance = block.ordered ? ++orderedInstance : 0;
                    for (const item of block.items) {
                        children.push(
                            new Paragraph({
                                numbering: {
                                    reference: block.ordered ? ORDERED_REF : BULLET_REF,
                                    level: 0,
                                    instance,
                                },
                                children: [new TextRun({ text: item })],
                            }),
                        );
                    }
                    break;
                }
                case 'table':
                    children.push(buildTable(block.header, block.rows));
                    break;
            }
        }

        const document = new Document({
            numbering: {
                config: [
                    {
                        reference: BULLET_REF,
                        levels: [
                            {
                                level: 0,
                                format: LevelFormat.BULLET,
                                text: '•',
                                alignment: 'left',
                            },
                        ],
                    },
                    {
                        reference: ORDERED_REF,
                        levels: [
                            {
                                level: 0,
                                format: LevelFormat.DECIMAL,
                                text: '%1.',
                                alignment: 'left',
                            },
                        ],
                    },
                ],
            },
            sections: [{ children }],
        });
        return Packer.toBuffer(document);
    }

    async read(
        document: Buffer,
        offset = 0,
        maxChars = DEFAULT_READ_CHARS,
    ): Promise<DocReadResult> {
        const parsed = await loadDocument(document);
        const { blocks, skippedImages } = extractBlocks(parsed.body, parsed.numbering);
        return paginate(blocks, skippedImages, offset, maxChars);
    }
}

function buildTable(header: readonly string[], rows: readonly (readonly string[])[]): Table {
    const cell = (text: string, bold: boolean): TableCell =>
        new TableCell({
            children: [
                new Paragraph({ children: [new TextRun({ text, bold: bold || undefined })] }),
            ],
        });
    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
            new TableRow({
                tableHeader: true,
                children: header.map((text) => cell(text, true)),
            }),
            ...rows.map((row) => new TableRow({ children: row.map((text) => cell(text, false)) })),
        ],
    });
}

const corrupted = (cause?: unknown): WorkspaceError =>
    new WorkspaceError(
        WorkspaceErrorCode.Corrupted,
        'Файл повреждён: не удалось прочитать docx',
        cause instanceof Error ? cause : undefined,
    );

interface LoadedDocument {
    body: XmlElement;
    /** numId -> нумерованный ли список. */
    numbering: Map<string, boolean>;
}

async function loadDocument(buffer: Buffer): Promise<LoadedDocument> {
    if (buffer.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) {
        throw new WorkspaceError(
            WorkspaceErrorCode.PasswordProtected,
            'Файл защищён паролем (или это старый формат Word); нужна версия docx без пароля',
        );
    }
    assertZipWithinLimits(buffer);
    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(buffer);
    } catch (error) {
        throw corrupted(error);
    }
    const documentFile = zip.file('word/document.xml');
    if (documentFile === null) {
        throw new WorkspaceError(WorkspaceErrorCode.NotDocx, 'Ожидался docx');
    }
    try {
        const xml = await readLimited(documentFile);
        const document = parseXml(xml);
        const body = firstChild(document, 'w:body');
        if (body === undefined) throw new Error('нет w:body');
        const numberingFile = zip.file('word/numbering.xml');
        const numbering =
            numberingFile === null
                ? new Map<string, boolean>()
                : parseNumbering(parseXml(await readLimited(numberingFile)));
        return { body, numbering };
    } catch (error) {
        throw corrupted(error);
    }
}

async function readLimited(file: JSZip.JSZipObject): Promise<string> {
    const data = await file.async('nodebuffer');
    if (data.length > MAX_XML_BYTES) throw new Error('XML слишком большой');
    return data.toString('utf8');
}

function parseNumbering(root: XmlElement): Map<string, boolean> {
    const abstractOrdered = new Map<string, boolean>();
    for (const abstract of childElements(root, 'w:abstractNum')) {
        const id = abstract.attrs['w:abstractNumId'];
        const levels = childElements(abstract, 'w:lvl');
        const level0 = levels.find((l) => (l.attrs['w:ilvl'] ?? '0') === '0') ?? levels.at(0);
        const format = level0 && firstChild(level0, 'w:numFmt')?.attrs['w:val'];
        if (id !== undefined)
            abstractOrdered.set(
                id,
                format !== undefined && format !== 'bullet' && format !== 'none',
            );
    }
    const result = new Map<string, boolean>();
    for (const num of childElements(root, 'w:num')) {
        const numId = num.attrs['w:numId'];
        const abstractId = firstChild(num, 'w:abstractNumId')?.attrs['w:val'];
        if (numId !== undefined && abstractId !== undefined) {
            result.set(numId, abstractOrdered.get(abstractId) ?? false);
        }
    }
    return result;
}

type ReadBlock = DocBlock;

function extractBlocks(
    body: XmlElement,
    numbering: Map<string, boolean>,
): { blocks: ReadBlock[]; skippedImages: number } {
    const blocks: ReadBlock[] = [];
    let skippedImages = 0;
    // Текущий список: соседние пункты с одним numId собираются в один блок.
    let openList: { numId: string; block: Extract<DocBlock, { type: 'list' }> } | undefined;

    const visit = (container: XmlElement): void => {
        for (const element of childElements(container)) {
            switch (element.name) {
                case 'w:p': {
                    const paragraph = readParagraph(element);
                    skippedImages += paragraph.images;
                    if (paragraph.text.length === 0 && paragraph.runs.length === 0) {
                        break;
                    }
                    if (paragraph.numId !== undefined) {
                        const text = paragraph.text;
                        if (openList?.numId === paragraph.numId) {
                            openList.block.items.push(text);
                        } else {
                            const block: Extract<DocBlock, { type: 'list' }> = {
                                type: 'list',
                                ordered: numbering.get(paragraph.numId) ?? false,
                                items: [text],
                            };
                            blocks.push(block);
                            openList = { numId: paragraph.numId, block };
                        }
                        break;
                    }
                    openList = undefined;
                    if (paragraph.heading !== undefined) {
                        blocks.push({
                            type: 'heading',
                            level: paragraph.heading,
                            text: paragraph.text,
                        });
                    } else {
                        blocks.push({ type: 'paragraph', runs: paragraph.runs });
                    }
                    break;
                }
                case 'w:tbl': {
                    openList = undefined;
                    const rows = childElements(element, 'w:tr').map((tr) =>
                        childElements(tr, 'w:tc').map((tc) => {
                            const cell = cellText(tc);
                            skippedImages += cell.images;
                            return cell.text;
                        }),
                    );
                    if (rows.length > 0) {
                        blocks.push({ type: 'table', header: rows[0], rows: rows.slice(1) });
                    }
                    break;
                }
                case 'w:sdt':
                case 'w:sdtContent':
                case 'w:customXml':
                    visit(element);
                    break;
                default:
                    break;
            }
        }
    };
    visit(body);
    return { blocks, skippedImages };
}

interface ParagraphRead {
    runs: { text: string; bold: boolean; italic: boolean }[];
    text: string;
    heading?: 1 | 2 | 3;
    numId?: string;
    images: number;
}

function headingLevel(n: number): 1 | 2 | 3 {
    if (n <= 1) return 1;
    return n === 2 ? 2 : 3;
}

function readParagraph(p: XmlElement): ParagraphRead {
    const properties = firstChild(p, 'w:pPr');
    const style = properties && firstChild(properties, 'w:pStyle')?.attrs['w:val'];
    const headingMatch = style === undefined ? null : /^heading\s*(\d)$/i.exec(style);
    const heading = headingMatch ? headingLevel(Number(headingMatch[1])) : undefined;
    const numPr = properties && firstChild(properties, 'w:numPr');
    const rawNumId = numPr && firstChild(numPr, 'w:numId')?.attrs['w:val'];
    const numId = rawNumId === undefined || rawNumId === '0' ? undefined : rawNumId;

    const runs: ParagraphRead['runs'] = [];
    let images = 0;
    const addText = (text: string, bold: boolean, italic: boolean): void => {
        if (text.length === 0) return;
        const last = runs.at(-1);
        if (last?.bold === bold && last.italic === italic) last.text += text;
        else runs.push({ text, bold, italic });
    };
    const walk = (node: XmlElement): void => {
        for (const child of childElements(node)) {
            if (child.name === 'w:r') {
                const rPr = firstChild(child, 'w:rPr');
                const bold = rPr !== undefined && isOn(firstChild(rPr, 'w:b'));
                const italic = rPr !== undefined && isOn(firstChild(rPr, 'w:i'));
                for (const part of childElements(child)) {
                    if (part.name === 'w:t') addText(textOf(part), bold, italic);
                    else if (part.name === 'w:tab') addText('\t', bold, italic);
                    else if (part.name === 'w:br' || part.name === 'w:cr')
                        addText('\n', bold, italic);
                    else images += countImages(part);
                }
            } else if (child.name !== 'w:pPr') {
                walk(child);
            }
        }
    };
    walk(p);

    const text = runs.map((r) => r.text).join('');
    // Абзац из одних пробелов не несёт содержания.
    if (text.trim().length === 0) return { runs: [], text: '', images };
    return { runs, text, heading, numId, images };
}

function cellText(tc: XmlElement): { text: string; images: number } {
    const parts: string[] = [];
    let images = 0;
    for (const p of childElements(tc, 'w:p')) {
        const paragraph = readParagraph(p);
        images += paragraph.images;
        parts.push(paragraph.text);
    }
    return { text: parts.join('\n'), images };
}

function isOn(element: XmlElement | undefined): boolean {
    if (element === undefined) return false;
    const value = element.attrs['w:val'];
    return value === undefined || !['0', 'false', 'off'].includes(value);
}

function textOf(element: XmlElement): string {
    return element.children.filter((c): c is string => typeof c === 'string').join('');
}

/** Рисунки внутри элемента; запасной вариант mc:Fallback не учитывается повторно. */
function countImages(element: XmlElement): number {
    if (element.name === 'w:drawing' || element.name === 'w:pict') return 1;
    if (element.name === 'mc:Fallback') return 0;
    return childElements(element).reduce((sum, child) => sum + countImages(child), 0);
}

function sizeOf(block: DocBlock): number {
    switch (block.type) {
        case 'heading':
            return block.text.length;
        case 'paragraph':
            return block.runs.reduce((sum, run) => sum + run.text.length, 0);
        case 'list':
            return block.items.reduce((sum, item) => sum + item.length, 0);
        case 'table':
            return [block.header, ...block.rows].flat().reduce((sum, cell) => sum + cell.length, 0);
    }
}

function paginate(
    blocks: ReadBlock[],
    skippedImages: number,
    offset: number,
    maxChars: number,
): DocReadResult {
    const page: DocBlock[] = [];
    let used = 0;
    let index = offset;
    for (; index < blocks.length; index++) {
        const size = sizeOf(blocks[index]);
        // Хотя бы один блок отдаём всегда, чтобы чтение не застревало на большом блоке.
        if (page.length > 0 && used + size > maxChars) break;
        page.push(blocks[index]);
        used += size;
    }
    return index < blocks.length
        ? { blocks: page, skippedImages, nextOffset: index }
        : { blocks: page, skippedImages };
}
