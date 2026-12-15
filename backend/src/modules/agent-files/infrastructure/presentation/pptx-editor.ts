import { Element, XMLSerializer, type Document } from '@xmldom/xmldom';
import type { EditOutcome } from '../../domain/edit-outcome';
import { EditOperationError } from '../../domain/errors';
import type { PptxEditOperation } from '../../domain/presentation/pptx-edit-operation';
import { NS, OoxmlDom } from '../ooxml-dom';
import {
    CONTENT_TYPES,
    PRESENTATION_PART,
    PRESENTATION_RELS,
    frameContent,
    hasFields,
    openPptx,
    paragraphsOf,
    relationshipsOf,
    relsPartOf,
    shapeId,
    shapeTree,
    slideRefs,
    type SlideRef,
} from './pptx-package';

const SLIDE_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const NOTES_TYPE = '/notesSlide';
const MAX_SLIDE_ID = 2147483647;

/** Неприменимая операция: превращается в EditOperationError с номером операции. */
class OperationFailure extends Error {}

const fail = (reason: string): never => {
    throw new OperationFailure(reason);
};

/**
 * Применяет операции к DOM презентации в памяти и пишет файл один раз. Номера слайдов в операциях
 * относятся к состоянию после предыдущих операций пачки.
 */
export async function editPptx(
    file: Buffer,
    operations: readonly PptxEditOperation[],
): Promise<{ file: Buffer; outcome: EditOutcome }> {
    const dom = await openPptx(file);
    const editor = new PptxEditor(dom, await slideRefs(dom));
    for (const [index, operation] of operations.entries()) {
        try {
            await editor.apply(operation);
        } catch (error) {
            if (error instanceof OperationFailure) {
                throw new EditOperationError(index + 1, error.message);
            }
            throw error;
        }
    }
    return {
        file: await dom.save(),
        outcome: {
            applied: operations.length,
            replacements: editor.replacements,
            warnings: editor.warnings,
        },
    };
}

class PptxEditor {
    replacements = 0;
    readonly warnings: string[] = [];
    private readonly serializer = new XMLSerializer();

    constructor(
        private readonly dom: OoxmlDom,
        private slides: SlideRef[],
    ) {}

    async apply(operation: PptxEditOperation): Promise<void> {
        switch (operation.type) {
            case 'set_shape_text':
                return this.setShapeText(operation);
            case 'set_table_cell':
                return this.setTableCell(operation);
            case 'replace_text':
                return this.replaceText(operation);
            case 'delete_slide':
                return this.deleteSlide(operation.slide);
            case 'duplicate_slide':
                return this.duplicateSlide(operation.slide, operation.after);
            case 'move_slide':
                return this.moveSlide(operation.slide, operation.to);
        }
    }

    private slideAt(number: number): SlideRef {
        const slide = this.slides.at(number - 1);
        if (slide === undefined) {
            return fail(
                `слайд ${String(number)} не найден (в презентации ${String(this.slides.length)})`,
            );
        }
        return slide;
    }

    private async slideRoot(ref: SlideRef): Promise<Element> {
        return OoxmlDom.root(await this.dom.part(ref.path));
    }

    private async touchSlide(ref: SlideRef): Promise<void> {
        await this.dom.part(ref.path);
        this.dom.touch(ref.path);
    }

    // --- текст ---

    private async setShapeText(
        operation: Extract<PptxEditOperation, { type: 'set_shape_text' }>,
    ): Promise<void> {
        const ref = this.slideAt(operation.slide);
        const tree = shapeTree(await this.slideRoot(ref));
        const label = `фигура ${String(operation.shape)} на слайде ${String(operation.slide)}`;
        const frames = findById(tree, operation.shape);
        if (frames === undefined) return fail(`${label} не найдена`);
        if (!OoxmlDom.isElement(frames, 'p', 'sp')) {
            return fail(`${label} нельзя править (это не текстовая фигура)`);
        }
        const txBody = OoxmlDom.child(frames, 'p', 'txBody');
        if (txBody === undefined) return fail(`${label} не содержит текста`);
        if (hasFields(txBody)) return fail(`${label} нельзя править (в тексте есть поля)`);
        this.rewrite(txBody, operation.paragraphs, label);
        await this.touchSlide(ref);
    }

    private async setTableCell(
        operation: Extract<PptxEditOperation, { type: 'set_table_cell' }>,
    ): Promise<void> {
        const ref = this.slideAt(operation.slide);
        const tree = shapeTree(await this.slideRoot(ref));
        const label = `таблица ${String(operation.table)} на слайде ${String(operation.slide)}`;
        const frame = findById(tree, operation.table);
        const table =
            frame !== undefined && OoxmlDom.isElement(frame, 'p', 'graphicFrame')
                ? frameContent(frame).table
                : undefined;
        if (table === undefined) return fail(`${label} не найдена`);
        const row = OoxmlDom.children(table, 'a', 'tr').at(operation.row - 1);
        if (row === undefined) {
            return fail(`строка ${String(operation.row)} не найдена (${label})`);
        }
        const cell = OoxmlDom.children(row, 'a', 'tc').at(operation.column - 1);
        if (cell === undefined) {
            return fail(
                `столбец ${String(operation.column)} не найден в строке ${String(operation.row)} (${label})`,
            );
        }
        const cellLabel = `ячейка (строка ${String(operation.row)}, столбец ${String(operation.column)}, ${label})`;
        if (cell.getAttribute('hMerge') === '1' || cell.getAttribute('vMerge') === '1') {
            return fail(`${cellLabel} входит в объединённую ячейку; правьте её начальную ячейку`);
        }
        const txBody = OoxmlDom.child(cell, 'a', 'txBody');
        if (txBody === undefined) return fail(`${cellLabel} нельзя править`);
        if (hasFields(txBody)) return fail(`${cellLabel} нельзя править (в тексте есть поля)`);
        this.rewrite(txBody, operation.text.split('\n'), cellLabel);
        await this.touchSlide(ref);
    }

    /**
     * Заменяет абзацы `txBody`: `a:bodyPr` и `a:lstStyle` остаются, новые абзацы получают `a:pPr`
     * первого абзаца и `a:rPr` его первого фрагмента.
     */
    private rewrite(txBody: Element, paragraphs: readonly string[], label: string): void {
        const old = paragraphsOf(txBody);
        const first = old.at(0);
        const pPr = first && OoxmlDom.child(first, 'a', 'pPr');
        const runs = old.flatMap((p) => OoxmlDom.children(p, 'a', 'r'));
        const sample = runs.at(0);
        let rPr = sample && OoxmlDom.child(sample, 'a', 'rPr');
        if (rPr === undefined) {
            const end = first && OoxmlDom.child(first, 'a', 'endParaRPr');
            rPr = end === undefined ? undefined : this.asRunProperties(end);
        }
        const fingerprints = new Set(
            runs
                .filter((run) => (OoxmlDom.child(run, 'a', 't')?.textContent ?? '') !== '')
                .map((run) => this.fingerprint(run)),
        );
        if (fingerprints.size > 1 || (old.length > 1 && !sameParagraphProperties(old))) {
            this.warnings.push(
                `${label}: оформление внутри текста было разным, новый текст получил оформление начала`,
            );
        }
        for (const paragraph of old) txBody.removeChild(paragraph);
        for (const text of paragraphs) {
            const paragraph = this.make(txBody, 'p');
            if (pPr !== undefined) paragraph.appendChild(cloneElement(pPr));
            text.split('\n').forEach((line, index) => {
                if (index > 0) {
                    const br = this.make(txBody, 'br');
                    if (rPr !== undefined) br.appendChild(cloneElement(rPr));
                    paragraph.appendChild(br);
                }
                if (line !== '' || (index === 0 && !text.includes('\n'))) {
                    paragraph.appendChild(this.makeRun(txBody, line, rPr));
                }
            });
            txBody.appendChild(paragraph);
        }
    }

    private fingerprint(run: Element): string {
        const properties = OoxmlDom.child(run, 'a', 'rPr');
        return properties === undefined ? '' : this.serializer.serializeToString(properties);
    }

    private make(near: Element, name: string): Element {
        const document = docOf(near);
        const prefix = near.lookupPrefix(NS.a);
        return document.createElementNS(NS.a, prefix === null ? name : `${prefix}:${name}`);
    }

    private makeRun(near: Element, text: string, rPr: Element | undefined): Element {
        const run = this.make(near, 'r');
        if (rPr !== undefined) run.appendChild(cloneElement(rPr));
        const t = this.make(near, 't');
        t.appendChild(docOf(near).createTextNode(text));
        run.appendChild(t);
        return run;
    }

    /** `a:endParaRPr` -> `a:rPr`: те же свойства оформления пустого абзаца. */
    private asRunProperties(end: Element): Element {
        const copy = this.make(end, 'rPr');
        for (let i = 0; i < end.attributes.length; i += 1) {
            const attribute = end.attributes.item(i);
            if (attribute !== null) copy.setAttribute(attribute.name, attribute.value);
        }
        for (const child of OoxmlDom.children(end)) copy.appendChild(cloneElement(child));
        return copy;
    }

    private async replaceText(
        operation: Extract<PptxEditOperation, { type: 'replace_text' }>,
    ): Promise<void> {
        const { find, replace } = operation;
        const targets =
            operation.slide === undefined
                ? this.slides.map((ref, index) => ({ ref, number: index + 1 }))
                : [{ ref: this.slideAt(operation.slide), number: operation.slide }];
        let total = 0;
        for (const { ref, number } of targets) {
            const tree = shapeTree(await this.slideRoot(ref));
            let changed = 0;
            for (const txBody of textBodies(tree)) {
                for (const paragraph of paragraphsOf(txBody)) {
                    changed += this.replaceInParagraph(
                        paragraph,
                        find,
                        replace,
                        `слайд ${String(number)}`,
                    );
                }
            }
            if (changed > 0) await this.touchSlide(ref);
            total += changed;
        }
        if (total === 0) {
            fail(
                operation.slide === undefined
                    ? `фраза «${find}» не найдена`
                    : `фраза «${find}» не найдена на слайде ${String(operation.slide)}`,
            );
        }
        this.replacements += total;
    }

    /** Замена в цепочках подряд идущих фрагментов; совпадение через границу фрагментов сливает их в первый. */
    private replaceInParagraph(
        paragraph: Element,
        find: string,
        replace: string,
        label: string,
    ): number {
        let count = 0;
        for (const runs of runChains(paragraph)) {
            const texts = runs.map(runText);
            const starts: number[] = [];
            let offset = 0;
            for (const text of texts) {
                starts.push(offset);
                offset += text.length;
            }
            const matches = occurrences(texts.join(''), find);
            if (matches.length === 0) continue;
            const runAt = (position: number): number => {
                let index = 0;
                while (index + 1 < runs.length && starts[index + 1] <= position) index += 1;
                return index;
            };
            const changed = new Set<number>();
            const removed = new Set<number>();
            let mixed = false;
            for (const start of [...matches].reverse()) {
                const end = start + find.length;
                const first = runAt(start);
                const last = runAt(Math.max(end - 1, start));
                texts[first] =
                    texts[first].slice(0, start - starts[first]) +
                    replace +
                    texts[last].slice(end - starts[last]);
                changed.add(first);
                for (let index = first + 1; index <= last; index += 1) {
                    removed.add(index);
                    if (this.fingerprint(runs[index]) !== this.fingerprint(runs[first]))
                        mixed = true;
                }
            }
            for (const index of changed) setRunText(runs[index], texts[index]);
            for (const index of removed) runs[index].parentNode?.removeChild(runs[index]);
            if (mixed) {
                this.warnings.push(
                    `${label}: фраза проходила через фрагменты с разным оформлением, результат получил оформление первого фрагмента`,
                );
            }
            count += matches.length;
        }
        return count;
    }

    // --- слайды ---

    private async presentationList(): Promise<Element> {
        const root = OoxmlDom.root(await this.dom.part(PRESENTATION_PART));
        const list = OoxmlDom.child(root, 'p', 'sldIdLst');
        if (list === undefined) throw new Error('В презентации нет p:sldIdLst');
        this.dom.touch(PRESENTATION_PART);
        return list;
    }

    private async deleteSlide(number: number): Promise<void> {
        if (this.slides.length === 1) return fail('нельзя удалить последний слайд презентации');
        const ref = this.slideAt(number);
        const rels = await relationshipsOf(this.dom, ref.path);
        const list = await this.presentationList();
        removeSectionEntry(docOf(list), ref.entry.getAttribute('id'));
        list.removeChild(ref.entry);

        await this.dropRelationship(PRESENTATION_RELS, ref.relId);
        const types = await this.dom.part(CONTENT_TYPES);
        this.removeOverride(types, ref.path);
        this.dom.touch(CONTENT_TYPES);
        for (const rel of rels) {
            if (!rel.type.endsWith(NOTES_TYPE)) continue;
            const notes = joinPath(ref.path, rel.target);
            this.removeOverride(types, notes);
            this.dom.removePart(notes);
            this.dom.removePart(relsPartOf(notes));
        }
        this.dom.removePart(ref.path);
        this.dom.removePart(relsPartOf(ref.path));
        this.slides = this.slides.filter((slide) => slide !== ref);
    }

    private async duplicateSlide(number: number, after: number): Promise<void> {
        const source = this.slideAt(number);
        if (after > this.slides.length) {
            return fail(
                `позиция «после слайда ${String(after)}» вне презентации (слайдов ${String(this.slides.length)})`,
            );
        }
        const path = this.freeSlidePath();
        const slideDocument = await this.dom.part(source.path);
        this.dom.addPart(path, this.serializer.serializeToString(slideDocument));

        const relsDocument = await this.dom.part(relsPartOf(source.path));
        const copy = relsDocument.cloneNode(true);
        const relsRoot = OoxmlDom.root(copy as Document);
        for (const element of OoxmlDom.children(relsRoot)) {
            const type = element.getAttribute('Type') ?? '';
            if (type.endsWith(NOTES_TYPE)) relsRoot.removeChild(element);
        }
        this.dom.addPart(relsPartOf(path), this.serializer.serializeToString(copy));

        const types = await this.dom.part(CONTENT_TYPES);
        const contentType = this.overrideType(types, source.path) ?? SLIDE_CONTENT_TYPE;
        this.addOverride(types, path, contentType);
        this.dom.touch(CONTENT_TYPES);

        const presentationRels = await this.dom.part(PRESENTATION_RELS);
        const relsRootElement = OoxmlDom.root(presentationRels);
        const existingIds = OoxmlDom.children(relsRootElement).map(
            (el) => el.getAttribute('Id') ?? '',
        );
        const relId = nextFreeId(existingIds);
        const relElement = presentationRels.createElementNS(
            relsRootElement.namespaceURI,
            'Relationship',
        );
        relElement.setAttribute('Id', relId);
        relElement.setAttribute(
            'Type',
            (await relationshipsOf(this.dom, PRESENTATION_PART)).find((r) => r.id === source.relId)
                ?.type ??
                'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
        );
        relElement.setAttribute('Target', path.replace(/^ppt\//, ''));
        relsRootElement.appendChild(relElement);
        this.dom.touch(PRESENTATION_RELS);

        const list = await this.presentationList();
        const ids = this.slides.map((slide) =>
            Number.parseInt(slide.entry.getAttribute('id') ?? '0', 10),
        );
        const newId = Math.max(255, ...ids) + 1;
        if (newId > MAX_SLIDE_ID) return fail('исчерпаны идентификаторы слайдов');
        const entry = docOf(list).createElementNS(NS.p, `${source.entry.prefix ?? 'p'}:sldId`);
        entry.setAttribute('id', String(newId));
        entry.setAttributeNS(NS.r, 'r:id', relId);
        const anchor = after === 0 ? undefined : this.slides[after - 1];
        list.insertBefore(entry, anchor === undefined ? list.firstChild : anchor.entry.nextSibling);
        addSectionEntry(
            docOf(list),
            newId,
            anchor === undefined ? undefined : anchor.entry.getAttribute('id'),
            this.slides[0]?.entry.getAttribute('id') ?? null,
        );
        const created: SlideRef = { entry, relId, path };
        this.slides.splice(after, 0, created);
    }

    private async moveSlide(number: number, to: number): Promise<void> {
        const ref = this.slideAt(number);
        if (to > this.slides.length) {
            return fail(
                `позиция ${String(to)} вне презентации (слайдов ${String(this.slides.length)})`,
            );
        }
        if (to === number) return;
        const list = await this.presentationList();
        const rest = this.slides.filter((slide) => slide !== ref);
        const before = rest.at(to - 1);
        list.removeChild(ref.entry);
        list.insertBefore(ref.entry, before === undefined ? null : before.entry);
        const previous = to > 1 ? rest.at(to - 2) : undefined;
        moveSectionEntry(
            docOf(list),
            ref.entry.getAttribute('id'),
            previous?.entry.getAttribute('id') ?? null,
            before?.entry.getAttribute('id') ?? null,
        );
        rest.splice(to - 1, 0, ref);
        this.slides = rest;
    }

    private freeSlidePath(): string {
        const used = new Set(this.dom.partNames());
        for (let n = 1; ; n += 1) {
            const path = `ppt/slides/slide${String(n)}.xml`;
            if (!used.has(path)) return path;
        }
    }

    private async dropRelationship(relsPart: string, id: string): Promise<void> {
        const document = await this.dom.part(relsPart);
        const root = OoxmlDom.root(document);
        for (const element of OoxmlDom.children(root)) {
            if (element.getAttribute('Id') === id) root.removeChild(element);
        }
        this.dom.touch(relsPart);
    }

    private overrideType(types: Document, path: string): string | undefined {
        return findOverride(types, path)?.getAttribute('ContentType') ?? undefined;
    }

    private removeOverride(types: Document, path: string): void {
        const override = findOverride(types, path);
        override?.parentNode?.removeChild(override);
    }

    private addOverride(types: Document, path: string, contentType: string): void {
        const root = OoxmlDom.root(types);
        const override = types.createElementNS(root.namespaceURI, 'Override');
        override.setAttribute('PartName', `/${path}`);
        override.setAttribute('ContentType', contentType);
        root.appendChild(override);
    }
}

function docOf(element: Element): Document {
    if (element.ownerDocument === null) throw new Error('У элемента нет документа');
    return element.ownerDocument;
}

function findOverride(types: Document, path: string): Element | undefined {
    return OoxmlDom.children(OoxmlDom.root(types)).find(
        (element) =>
            element.localName === 'Override' && element.getAttribute('PartName') === `/${path}`,
    );
}

function joinPath(owner: string, target: string): string {
    const segments = target.startsWith('/') ? [] : owner.split('/').slice(0, -1);
    for (const segment of target.split('/')) {
        if (segment === '..') segments.pop();
        else if (segment !== '.' && segment !== '') segments.push(segment);
    }
    return segments.join('/');
}

function nextFreeId(existing: readonly string[]): string {
    const numbers = existing.map((id) => Number.parseInt(/(\d+)$/.exec(id)?.[1] ?? '0', 10));
    return `rId${String(Math.max(0, ...numbers) + 1)}`;
}

/** Фигура с таким `id` в дереве, включая группы. */
function findById(tree: Element, id: number): Element | undefined {
    for (const node of OoxmlDom.children(tree)) {
        if (shapeId(node) === id && !OoxmlDom.isElement(node, 'p', 'grpSp')) return node;
        if (OoxmlDom.isElement(node, 'p', 'grpSp')) {
            const inner = findById(node, id);
            if (inner !== undefined) return inner;
        }
    }
    return undefined;
}

/** Все `txBody` слайда: фигуры (с группами) и ячейки таблиц. */
function textBodies(tree: Element): Element[] {
    const result: Element[] = [];
    for (const node of OoxmlDom.children(tree)) {
        if (OoxmlDom.isElement(node, 'p', 'grpSp')) result.push(...textBodies(node));
        else if (OoxmlDom.isElement(node, 'p', 'sp')) {
            const txBody = OoxmlDom.child(node, 'p', 'txBody');
            if (txBody !== undefined) result.push(txBody);
        } else if (OoxmlDom.isElement(node, 'p', 'graphicFrame')) {
            const table = frameContent(node).table;
            if (table === undefined) continue;
            for (const row of OoxmlDom.children(table, 'a', 'tr')) {
                for (const cell of OoxmlDom.children(row, 'a', 'tc')) {
                    const txBody = OoxmlDom.child(cell, 'a', 'txBody');
                    if (txBody !== undefined) result.push(txBody);
                }
            }
        }
    }
    return result;
}

/** Цепочки подряд идущих текстовых фрагментов абзаца; поля и переводы строк разрывают цепочку. */
function runChains(paragraph: Element): Element[][] {
    const chains: Element[][] = [];
    let current: Element[] = [];
    for (const child of OoxmlDom.children(paragraph)) {
        if (OoxmlDom.isElement(child, 'a', 'r')) {
            current.push(child);
        } else if (
            !OoxmlDom.isElement(child, 'a', 'pPr') &&
            !OoxmlDom.isElement(child, 'a', 'endParaRPr')
        ) {
            if (current.length > 0) chains.push(current);
            current = [];
        }
    }
    if (current.length > 0) chains.push(current);
    return chains;
}

function runText(run: Element): string {
    return OoxmlDom.child(run, 'a', 't')?.textContent ?? '';
}

function setRunText(run: Element, text: string): void {
    const t = OoxmlDom.child(run, 'a', 't');
    if (t === undefined) return;
    while (t.firstChild !== null) t.removeChild(t.firstChild);
    t.appendChild(docOf(run).createTextNode(text));
}

function cloneElement(element: Element): Element {
    const copy = element.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Не удалось скопировать элемент');
    return copy;
}

function sameParagraphProperties(paragraphs: readonly Element[]): boolean {
    const serializer = new XMLSerializer();
    const keys = paragraphs.map((p) => {
        const pPr = OoxmlDom.child(p, 'a', 'pPr');
        return pPr === undefined ? '' : serializer.serializeToString(pPr);
    });
    return new Set(keys).size <= 1;
}

/** Непересекающиеся вхождения `find` (с учётом регистра), позиции начала. */
function occurrences(text: string, find: string): number[] {
    const result: number[] = [];
    for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + find.length)) {
        result.push(at);
    }
    return result;
}

// --- разделы презентации (p14:sectionLst в p:extLst): ссылаются на слайды по id ---

function sectionEntries(document: Document): Element[] {
    const found: Element[] = [];
    const all = document.getElementsByTagName('*');
    for (let i = 0; i < all.length; i += 1) {
        const element = all.item(i);
        if (
            element !== null &&
            element.localName === 'sldId' &&
            element.namespaceURI !== NS.p &&
            element.parentNode?.nodeName.endsWith('sldIdLst') === true
        ) {
            found.push(element);
        }
    }
    return found;
}

function removeSectionEntry(document: Document, id: string | null): void {
    for (const entry of sectionEntries(document)) {
        if (entry.getAttribute('id') === id) entry.parentNode?.removeChild(entry);
    }
}

function addSectionEntry(
    document: Document,
    newId: number,
    afterId: string | null | undefined,
    firstId: string | null,
): void {
    const entries = sectionEntries(document);
    const anchor = entries.find((entry) => entry.getAttribute('id') === (afterId ?? firstId));
    if (anchor === undefined) return;
    const copy = cloneElement(anchor);
    copy.setAttribute('id', String(newId));
    anchor.parentNode?.insertBefore(copy, afterId === undefined ? anchor : anchor.nextSibling);
}

function moveSectionEntry(
    document: Document,
    id: string | null,
    previousId: string | null,
    nextId: string | null,
): void {
    const entries = sectionEntries(document);
    const moved = entries.find((entry) => entry.getAttribute('id') === id);
    if (moved === undefined) return;
    const previous = entries.find((entry) => entry.getAttribute('id') === previousId);
    const next = entries.find((entry) => entry.getAttribute('id') === nextId);
    moved.parentNode?.removeChild(moved);
    if (previous !== undefined) previous.parentNode?.insertBefore(moved, previous.nextSibling);
    else if (next !== undefined) next.parentNode?.insertBefore(moved, next);
}
