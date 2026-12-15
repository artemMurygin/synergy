import type { Element } from '@xmldom/xmldom';
import {
    PresentationText,
    type ReadShape,
    type ReadSlide,
    type ReadTable,
} from '../../domain/presentation/presentation-text';
import { OoxmlDom } from '../ooxml-dom';
import {
    frameContent,
    hasFields,
    openPptx,
    paragraphText,
    paragraphsOf,
    relationshipsOf,
    resolveTarget,
    shapeId,
    shapeTree,
    slideRefs,
} from './pptx-package';

const NOTES_TYPE = '/notesSlide';

/** Читает pptx как текст по слайдам с идентификаторами фигур; объём ограничен `maxChars`. */
export async function readPptx(
    file: Buffer,
    fromSlide: number,
    maxChars: number,
): Promise<PresentationText> {
    const dom = await openPptx(file);
    const refs = await slideRefs(dom);
    const slides: ReadSlide[] = [];
    for (const [index, ref] of refs.entries()) {
        const slide = OoxmlDom.root(await dom.part(ref.path));
        const content = collect(shapeTree(slide));
        const notesRel = (await relationshipsOf(dom, ref.path)).find((rel) =>
            rel.type.endsWith(NOTES_TYPE),
        );
        const notes =
            notesRel === undefined
                ? []
                : await readNotes(dom, resolveTarget(ref.path, notesRel.target));
        slides.push({
            number: index + 1,
            shapes: content.shapes,
            tables: content.tables,
            notes,
            skippedImages: content.images,
        });
    }
    return PresentationText.page(slides, { fromSlide, maxChars });
}

interface Collected {
    shapes: ReadShape[];
    tables: ReadTable[];
    images: number;
}

/** Фигуры дерева по порядку документа; группы разворачиваются. */
function collect(tree: Element): Collected {
    const result: Collected = { shapes: [], tables: [], images: 0 };
    const walk = (parent: Element): void => {
        for (const node of OoxmlDom.children(parent)) {
            if (OoxmlDom.isElement(node, 'p', 'grpSp')) walk(node);
            else if (OoxmlDom.isElement(node, 'p', 'pic')) result.images += 1;
            else if (OoxmlDom.isElement(node, 'p', 'sp')) readShape(node, result);
            else if (OoxmlDom.isElement(node, 'p', 'graphicFrame')) readFrame(node, result);
        }
    };
    walk(tree);
    return result;
}

function placeholderType(shape: Element): string | undefined {
    const nv = OoxmlDom.child(shape, 'p', 'nvSpPr');
    const nvPr = nv && OoxmlDom.child(nv, 'p', 'nvPr');
    const ph = nvPr && OoxmlDom.child(nvPr, 'p', 'ph');
    return ph?.getAttribute('type') ?? (ph === undefined ? undefined : 'body');
}

function readShape(shape: Element, into: Collected): void {
    const id = shapeId(shape);
    const txBody = OoxmlDom.child(shape, 'p', 'txBody');
    if (id === undefined || txBody === undefined) return;
    const paragraphs = paragraphsOf(txBody).map(paragraphText);
    const placeholder = placeholderType(shape);
    const hasText = paragraphs.some((text) => text.length > 0);
    if (!hasText && placeholder === undefined) return;
    const kind =
        placeholder === 'title' || placeholder === 'ctrTitle'
            ? 'title'
            : placeholder === 'subTitle'
              ? 'subtitle'
              : 'text';
    into.shapes.push({ id, kind, paragraphs, editable: !hasFields(txBody) });
}

function readFrame(frame: Element, into: Collected): void {
    const id = shapeId(frame);
    if (id === undefined) return;
    const content = frameContent(frame);
    if (content.kind === 'smartart') {
        into.shapes.push({ id, kind: 'smartart', paragraphs: [], editable: false });
    } else if (content.table !== undefined) {
        const cells = OoxmlDom.children(content.table, 'a', 'tr').map((row) =>
            OoxmlDom.children(row, 'a', 'tc'),
        );
        const rows = cells.map((row) =>
            row.map((cell) => {
                const txBody = OoxmlDom.child(cell, 'a', 'txBody');
                return txBody === undefined
                    ? ''
                    : paragraphsOf(txBody).map(paragraphText).join('\n');
            }),
        );
        const editable = !cells.some((row) =>
            row.some((cell) => {
                const txBody = OoxmlDom.child(cell, 'a', 'txBody');
                return txBody !== undefined && hasFields(txBody);
            }),
        );
        into.tables.push({ id, rows, editable });
    }
}

/** Заметки докладчика: абзацы текстового поля `body` страницы заметок. */
async function readNotes(dom: OoxmlDom, path: string): Promise<string[]> {
    if (!dom.hasPart(path)) return [];
    const notes = OoxmlDom.root(await dom.part(path));
    const result: string[] = [];
    for (const shape of OoxmlDom.children(shapeTree(notes), 'p', 'sp')) {
        if (placeholderType(shape) !== 'body') continue;
        const txBody = OoxmlDom.child(shape, 'p', 'txBody');
        if (txBody === undefined) continue;
        for (const paragraph of paragraphsOf(txBody)) {
            const text = paragraphText(paragraph);
            if (text.length > 0) result.push(text);
        }
    }
    return result;
}
