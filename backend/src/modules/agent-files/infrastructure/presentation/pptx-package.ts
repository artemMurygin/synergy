import type { Element } from '@xmldom/xmldom';
import { WorkspaceError, WorkspaceErrorCode } from '../../domain/errors';
import { OoxmlDom } from '../ooxml-dom';

export const PRESENTATION_PART = 'ppt/presentation.xml';
export const PRESENTATION_RELS = 'ppt/_rels/presentation.xml.rels';
export const CONTENT_TYPES = '[Content_Types].xml';

export interface Relationship {
    readonly element: Element;
    readonly id: string;
    readonly type: string;
    readonly target: string;
}

/** Открывает pptx; файл без `ppt/presentation.xml` — не презентация. */
export async function openPptx(file: Buffer): Promise<OoxmlDom> {
    const dom = await OoxmlDom.open(file);
    if (!dom.hasPart(PRESENTATION_PART)) {
        throw new WorkspaceError(WorkspaceErrorCode.NotPptx, 'Ожидался pptx');
    }
    return dom;
}

export function relsPartOf(part: string): string {
    const slash = part.lastIndexOf('/');
    return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
}

/** Путь цели связи относительно части-владельца, без `..` и ведущего `/`. */
export function resolveTarget(part: string, target: string): string {
    const segments = target.startsWith('/') ? [] : part.split('/').slice(0, -1);
    for (const segment of target.split('/')) {
        if (segment === '..') segments.pop();
        else if (segment !== '.' && segment !== '') segments.push(segment);
    }
    return segments.join('/');
}

/** Связи части; нет файла связей — пусто. */
export async function relationshipsOf(dom: OoxmlDom, part: string): Promise<Relationship[]> {
    const path = relsPartOf(part);
    if (!dom.hasPart(path)) return [];
    const document = await dom.part(path);
    return OoxmlDom.children(OoxmlDom.root(document))
        .filter((element) => element.localName === 'Relationship')
        .map((element) => ({
            element,
            id: element.getAttribute('Id') ?? '',
            type: element.getAttribute('Type') ?? '',
            target: element.getAttribute('Target') ?? '',
        }));
}

export interface SlideRef {
    /** Элемент `p:sldId` в `p:sldIdLst`. */
    readonly entry: Element;
    readonly relId: string;
    /** Путь части слайда в архиве. */
    readonly path: string;
}

/** Слайды в порядке `p:sldIdLst`. */
export async function slideRefs(dom: OoxmlDom): Promise<SlideRef[]> {
    const presentation = OoxmlDom.root(await dom.part(PRESENTATION_PART));
    const list = OoxmlDom.child(presentation, 'p', 'sldIdLst');
    if (list === undefined) return [];
    const rels = await relationshipsOf(dom, PRESENTATION_PART);
    return OoxmlDom.children(list, 'p', 'sldId').map((entry) => {
        const relId = OoxmlDom.attr(entry, 'r', 'id') ?? '';
        const rel = rels.find((candidate) => candidate.id === relId);
        if (rel === undefined) {
            throw new WorkspaceError(
                WorkspaceErrorCode.Corrupted,
                `Файл повреждён: у слайда нет связи ${relId}`,
            );
        }
        return { entry, relId, path: resolveTarget(PRESENTATION_PART, rel.target) };
    });
}

/** Дерево фигур слайда `p:cSld/p:spTree`. */
export function shapeTree(slide: Element): Element {
    const tree = OoxmlDom.child(slide, 'p', 'cSld');
    const spTree = tree && OoxmlDom.child(tree, 'p', 'spTree');
    if (spTree === undefined) {
        throw new WorkspaceError(
            WorkspaceErrorCode.Corrupted,
            'Файл повреждён: у слайда нет p:spTree',
        );
    }
    return spTree;
}

/** `p:cNvPr` фигуры любого вида (`p:nvSpPr`, `p:nvGraphicFramePr`, `p:nvPicPr` и т. п.). */
export function nonVisualProps(shape: Element): Element | undefined {
    const nv = OoxmlDom.children(shape).find((child) => child.localName?.startsWith('nv') === true);
    return nv && OoxmlDom.child(nv, 'p', 'cNvPr');
}

export function shapeId(shape: Element): number | undefined {
    const raw = nonVisualProps(shape)?.getAttribute('id');
    const id = raw === null || raw === undefined ? NaN : Number.parseInt(raw, 10);
    return Number.isInteger(id) ? id : undefined;
}

/** Абзацы текста: `a:p` внутри `txBody`. */
export function paragraphsOf(txBody: Element): Element[] {
    return OoxmlDom.children(txBody, 'a', 'p');
}

/** Текст абзаца: фрагменты и поля подряд, `a:br` — перевод строки. */
export function paragraphText(paragraph: Element): string {
    return OoxmlDom.children(paragraph)
        .map((child) => {
            if (OoxmlDom.isElement(child, 'a', 'br')) return '\n';
            if (OoxmlDom.isElement(child, 'a', 'r') || OoxmlDom.isElement(child, 'a', 'fld')) {
                const t = OoxmlDom.child(child, 'a', 't');
                return t?.textContent ?? '';
            }
            return '';
        })
        .join('');
}

/** В абзацах есть поля (номер слайда, дата): такой текст не переписываем. */
export function hasFields(txBody: Element): boolean {
    return paragraphsOf(txBody).some((p) => OoxmlDom.child(p, 'a', 'fld') !== undefined);
}

export const SMARTART_URI = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
const TABLE_URI = 'http://schemas.openxmlformats.org/drawingml/2006/table';

export type FrameContent = 'table' | 'smartart' | 'other';

/** Что лежит в `p:graphicFrame`. */
export function frameContent(frame: Element): { kind: FrameContent; table?: Element } {
    const graphic = OoxmlDom.child(frame, 'a', 'graphic');
    const data = graphic && OoxmlDom.child(graphic, 'a', 'graphicData');
    if (data === undefined) return { kind: 'other' };
    const table = OoxmlDom.child(data, 'a', 'tbl');
    if (table !== undefined && data.getAttribute('uri') === TABLE_URI)
        return { kind: 'table', table };
    if (data.getAttribute('uri') === SMARTART_URI) return { kind: 'smartart' };
    return { kind: 'other' };
}
