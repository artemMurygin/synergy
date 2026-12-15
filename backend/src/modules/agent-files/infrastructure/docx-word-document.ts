import { Injectable } from '@nestjs/common';
import type { ReadBlock, ReadListItem } from '../domain/doc-block';
import type { DocxEditOperation } from '../domain/docx-edit-operation';
import type { EditOutcome } from '../domain/edit-outcome';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import type { Element } from '@xmldom/xmldom';
import { editDocx } from './docx-editor';
import { isEditableParagraph, paragraphsOf } from './docx-paragraph';
import { OoxmlDom } from './ooxml-dom';
import type { DocReadResult } from '../domain/ports/word-document.port';
import { WordDocumentPort } from '../domain/ports/word-document.port';

const DEFAULT_READ_CHARS = 8000;

const DOCUMENT_PART = 'word/document.xml';
const NUMBERING_PART = 'word/numbering.xml';

/** docx: чтение и правка через разбор XML. */
@Injectable()
export class DocxWordDocument extends WordDocumentPort {
    async read(
        document: Buffer,
        offset = 0,
        maxChars = DEFAULT_READ_CHARS,
    ): Promise<DocReadResult> {
        const parsed = await loadDocument(document);
        const { blocks, skippedImages } = extractBlocks(parsed.body, parsed.numbering);
        return paginate(blocks, skippedImages, offset, maxChars);
    }

    edit(input: {
        file: Buffer;
        operations: readonly DocxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }> {
        return editDocx(input.file, input.operations);
    }
}

const corrupted = (detail: string): WorkspaceError =>
    new WorkspaceError(WorkspaceErrorCode.Corrupted, `Файл повреждён: ${detail}`);

interface LoadedDocument {
    body: Element;
    /** numId -> нумерованный ли список. */
    numbering: Map<string, boolean>;
}

async function loadDocument(buffer: Buffer): Promise<LoadedDocument> {
    const dom = await OoxmlDom.open(buffer);
    if (!dom.hasPart(DOCUMENT_PART)) {
        throw new WorkspaceError(WorkspaceErrorCode.NotDocx, 'Ожидался docx');
    }
    const document = await dom.part(DOCUMENT_PART);
    const body = OoxmlDom.child(OoxmlDom.root(document), 'w', 'body');
    if (body === undefined) throw corrupted('в документе нет w:body');
    const numbering = dom.hasPart(NUMBERING_PART)
        ? parseNumbering(OoxmlDom.root(await dom.part(NUMBERING_PART)))
        : new Map<string, boolean>();
    return { body, numbering };
}

function parseNumbering(root: Element): Map<string, boolean> {
    const abstractOrdered = new Map<string, boolean>();
    for (const abstract of OoxmlDom.children(root, 'w', 'abstractNum')) {
        const id = OoxmlDom.attr(abstract, 'w', 'abstractNumId');
        const levels = OoxmlDom.children(abstract, 'w', 'lvl');
        const level0 =
            levels.find((l) => (OoxmlDom.attr(l, 'w', 'ilvl') ?? '0') === '0') ?? levels.at(0);
        const numFmt = level0 && OoxmlDom.child(level0, 'w', 'numFmt');
        const format = numFmt && OoxmlDom.attr(numFmt, 'w', 'val');
        if (id !== undefined)
            abstractOrdered.set(
                id,
                format !== undefined && format !== 'bullet' && format !== 'none',
            );
    }
    const result = new Map<string, boolean>();
    for (const num of OoxmlDom.children(root, 'w', 'num')) {
        const numId = OoxmlDom.attr(num, 'w', 'numId');
        const abstractNum = OoxmlDom.child(num, 'w', 'abstractNumId');
        const abstractId = abstractNum && OoxmlDom.attr(abstractNum, 'w', 'val');
        if (numId !== undefined && abstractId !== undefined) {
            result.set(numId, abstractOrdered.get(abstractId) ?? false);
        }
    }
    return result;
}

function extractBlocks(
    body: Element,
    numbering: Map<string, boolean>,
): { blocks: ReadBlock[]; skippedImages: number } {
    const blocks: ReadBlock[] = [];
    let skippedImages = 0;
    let paragraphNumber = 0;
    let tableNumber = 0;
    // Текущий список: соседние пункты с одним numId собираются в один блок.
    let openList: { numId: string; items: ReadListItem[] } | undefined;

    const visit = (container: Element, insideControl: boolean): void => {
        for (const element of OoxmlDom.children(container)) {
            if (OoxmlDom.isElement(element, 'w', 'p')) {
                // Номера только у абзацев верхнего уровня w:body; в w:sdt правка запрещена.
                const paragraph = insideControl ? undefined : ++paragraphNumber;
                const read = readParagraph(element);
                skippedImages += read.images;
                if (read.text.length === 0 && read.runs.length === 0) continue;
                const editable = !insideControl && isEditableParagraph(element);
                if (read.numId !== undefined) {
                    const item: ReadListItem = { text: read.text, paragraph, editable };
                    if (openList?.numId === read.numId) {
                        openList.items.push(item);
                    } else {
                        const items = [item];
                        blocks.push({
                            type: 'list',
                            ordered: numbering.get(read.numId) ?? false,
                            items,
                        });
                        openList = { numId: read.numId, items };
                    }
                    continue;
                }
                openList = undefined;
                blocks.push(
                    read.heading === undefined
                        ? { type: 'paragraph', runs: read.runs, paragraph, editable }
                        : {
                              type: 'heading',
                              level: read.heading,
                              text: read.text,
                              paragraph,
                              editable,
                          },
                );
            } else if (OoxmlDom.isElement(element, 'w', 'tbl')) {
                openList = undefined;
                const table = insideControl ? undefined : ++tableNumber;
                const read = readTable(element, table === undefined);
                skippedImages += read.images;
                if (read.block !== undefined) blocks.push({ ...read.block, table });
            } else if (
                OoxmlDom.isElement(element, 'w', 'sdt') ||
                OoxmlDom.isElement(element, 'w', 'sdtContent') ||
                OoxmlDom.isElement(element, 'w', 'customXml')
            ) {
                visit(element, true);
            }
        }
    };
    visit(body, false);
    return { blocks, skippedImages };
}

type TableBlock = Extract<ReadBlock, { type: 'table' }>;

function readTable(tbl: Element, insideControl: boolean): { block?: TableBlock; images: number } {
    let images = 0;
    const texts: string[][] = [];
    const columns: number[][] = [];
    const locked: { row: number; column: number }[] = [];
    for (const tr of OoxmlDom.children(tbl, 'w', 'tr')) {
        const row = texts.length + 1;
        const rowTexts: string[] = [];
        const rowColumns: number[] = [];
        const trPr = OoxmlDom.child(tr, 'w', 'trPr');
        const gridBefore = trPr && OoxmlDom.child(trPr, 'w', 'gridBefore');
        let column = 1 + (gridBefore === undefined ? 0 : gridSpanOf(gridBefore));
        for (const tc of OoxmlDom.children(tr, 'w', 'tc')) {
            const tcPr = OoxmlDom.child(tc, 'w', 'tcPr');
            const cell = readCell(tc);
            images += cell.images;
            rowTexts.push(cell.text);
            rowColumns.push(column);
            if (insideControl || !cell.editable) locked.push({ row, column });
            column += gridSpanOf(tcPr && OoxmlDom.child(tcPr, 'w', 'gridSpan'));
        }
        texts.push(rowTexts);
        columns.push(rowColumns);
    }
    if (texts.length === 0) return { images };
    const merged = columns.some((row) => row.some((column, i) => column !== i + 1));
    return {
        images,
        block: {
            type: 'table',
            header: texts[0],
            rows: texts.slice(1),
            ...(merged ? { columns } : {}),
            ...(locked.length > 0 && !insideControl ? { lockedCells: locked } : {}),
            editable: !insideControl,
        },
    };
}

function gridSpanOf(element: Element | undefined): number {
    const raw = element && OoxmlDom.attr(element, 'w', 'val');
    const span = raw === undefined ? 1 : Number.parseInt(raw, 10);
    return Number.isInteger(span) && span > 0 ? span : 1;
}

function readCell(tc: Element): { text: string; images: number; editable: boolean } {
    const parts: string[] = [];
    let images = 0;
    let editable = true;
    for (const p of paragraphsOf(tc)) {
        const paragraph = readParagraph(p);
        images += paragraph.images;
        parts.push(paragraph.text);
        if (!isEditableParagraph(p)) editable = false;
    }
    return { text: parts.join('\n'), images, editable };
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

function readParagraph(p: Element): ParagraphRead {
    const properties = OoxmlDom.child(p, 'w', 'pPr');
    const pStyle = properties && OoxmlDom.child(properties, 'w', 'pStyle');
    const style = pStyle && OoxmlDom.attr(pStyle, 'w', 'val');
    const headingMatch = style === undefined ? null : /^heading\s*(\d)$/i.exec(style);
    const heading = headingMatch ? headingLevel(Number(headingMatch[1])) : undefined;
    const numPr = properties && OoxmlDom.child(properties, 'w', 'numPr');
    const numIdElement = numPr && OoxmlDom.child(numPr, 'w', 'numId');
    const rawNumId = numIdElement && OoxmlDom.attr(numIdElement, 'w', 'val');
    const numId = rawNumId === undefined || rawNumId === '0' ? undefined : rawNumId;

    const runs: ParagraphRead['runs'] = [];
    let images = 0;
    const addText = (text: string, bold: boolean, italic: boolean): void => {
        if (text.length === 0) return;
        const last = runs.at(-1);
        if (last?.bold === bold && last.italic === italic) last.text += text;
        else runs.push({ text, bold, italic });
    };
    const walk = (node: Element): void => {
        for (const child of OoxmlDom.children(node)) {
            if (OoxmlDom.isElement(child, 'w', 'r')) {
                const rPr = OoxmlDom.child(child, 'w', 'rPr');
                const bold = rPr !== undefined && isOn(OoxmlDom.child(rPr, 'w', 'b'));
                const italic = rPr !== undefined && isOn(OoxmlDom.child(rPr, 'w', 'i'));
                for (const part of OoxmlDom.children(child)) {
                    if (OoxmlDom.isElement(part, 'w', 't')) {
                        addText(part.textContent ?? '', bold, italic);
                    } else if (OoxmlDom.isElement(part, 'w', 'tab')) addText('\t', bold, italic);
                    else if (
                        OoxmlDom.isElement(part, 'w', 'br') ||
                        OoxmlDom.isElement(part, 'w', 'cr')
                    )
                        addText('\n', bold, italic);
                    else images += countImages(part);
                }
            } else if (!OoxmlDom.isElement(child, 'w', 'pPr')) {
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

function isOn(element: Element | undefined): boolean {
    if (element === undefined) return false;
    const value = OoxmlDom.attr(element, 'w', 'val');
    return value === undefined || !['0', 'false', 'off'].includes(value);
}

/** Рисунки внутри элемента; запасной вариант mc:Fallback не учитывается повторно. */
function countImages(element: Element): number {
    if (OoxmlDom.isElement(element, 'w', 'drawing') || OoxmlDom.isElement(element, 'w', 'pict'))
        return 1;
    if (element.nodeName === 'mc:Fallback') return 0;
    return OoxmlDom.children(element).reduce((sum, child) => sum + countImages(child), 0);
}

function sizeOf(block: ReadBlock): number {
    switch (block.type) {
        case 'heading':
            return block.text.length;
        case 'paragraph':
            return block.runs.reduce((sum, run) => sum + run.text.length, 0);
        case 'list':
            return block.items.reduce((sum, item) => sum + item.text.length, 0);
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
    const page: ReadBlock[] = [];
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
