import { Element, XMLSerializer, type Document } from '@xmldom/xmldom';
import type { DocxEditOperation } from '../domain/docx-edit-operation';
import type { EditOutcome } from '../domain/edit-outcome';
import { EditOperationError, WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { isEditableParagraph, paragraphsOf } from './docx-paragraph';
import { NS, OoxmlDom } from './ooxml-dom';

const DOCUMENT_PART = 'word/document.xml';
const LOCKED_REASON = 'поля, ревизии или элемент управления';
/** Содержимое, внутри которого лежат чужие абзацы (текстовые рамки): при поиске текстовых фрагментов не заходим. */
const OPAQUE = new Set(['drawing', 'pict', 'object', 'AlternateContent']);
/** Дочерние элементы фрагмента, которые считаются «чистым текстом»: их можно переписать целиком. */
const PLAIN_RUN_CHILDREN = new Set(['rPr', 't', 'tab', 'br', 'cr', 'lastRenderedPageBreak']);

/** Неприменимая операция: превращается в EditOperationError с номером операции. */
class OperationFailure extends Error {}

const fail = (reason: string): never => {
    throw new OperationFailure(reason);
};

/**
 * Применяет операции к DOM документа в памяти и пишет файл один раз. Номера абзацев и таблиц
 * относятся к документу до правки (как в `docx_read`) и не сдвигаются внутри пачки.
 */
export async function editDocx(
    file: Buffer,
    operations: readonly DocxEditOperation[],
): Promise<{ file: Buffer; outcome: EditOutcome }> {
    const dom = await OoxmlDom.open(file);
    if (!dom.hasPart(DOCUMENT_PART)) {
        throw new WorkspaceError(WorkspaceErrorCode.NotDocx, 'Ожидался docx');
    }
    const document = await dom.part(DOCUMENT_PART);
    const body = OoxmlDom.child(OoxmlDom.root(document), 'w', 'body');
    if (body === undefined) {
        throw new WorkspaceError(WorkspaceErrorCode.Corrupted, 'Файл повреждён: нет w:body');
    }
    const editor = new DocxEditor(document, body);
    operations.forEach((operation, index) => {
        try {
            editor.apply(operation);
        } catch (error) {
            if (error instanceof OperationFailure) {
                throw new EditOperationError(index + 1, error.message);
            }
            throw error;
        }
    });
    dom.touch(DOCUMENT_PART);
    return {
        file: await dom.save(),
        outcome: {
            applied: operations.length,
            replacements: editor.replacements,
            warnings: editor.warnings,
        },
    };
}

class DocxEditor {
    replacements = 0;
    readonly warnings: string[] = [];
    private readonly paragraphs: Element[];
    private readonly tables: Element[];
    private readonly deleted = new Set<Element>();
    /** Последний вставленный после образца абзац: следующая вставка идёт за ним, порядок сохраняется. */
    private readonly lastInserted = new Map<Element, Element>();
    private readonly serializer = new XMLSerializer();

    constructor(
        private readonly document: Document,
        private readonly body: Element,
    ) {
        this.paragraphs = paragraphsOf(body);
        this.tables = OoxmlDom.children(body, 'w', 'tbl');
    }

    apply(operation: DocxEditOperation): void {
        switch (operation.type) {
            case 'set_paragraph_text': {
                const paragraph = this.editableParagraph(operation.paragraph);
                this.setParagraphText(
                    paragraph,
                    operation.text,
                    `абзац ${String(operation.paragraph)}`,
                );
                return;
            }
            case 'set_table_cell':
                this.setTableCell(operation);
                return;
            case 'replace_text':
                this.replaceText(operation);
                return;
            case 'delete_paragraph': {
                const paragraph = this.editableParagraph(operation.paragraph);
                const properties = OoxmlDom.child(paragraph, 'w', 'pPr');
                if (properties !== undefined && OoxmlDom.child(properties, 'w', 'sectPr')) {
                    fail(`абзац ${String(operation.paragraph)} содержит разрыв раздела`);
                }
                paragraph.parentNode?.removeChild(paragraph);
                this.deleted.add(paragraph);
                return;
            }
            case 'insert_paragraph_after':
                this.insertParagraphAfter(
                    this.editableParagraph(operation.paragraph),
                    operation.text,
                );
                return;
        }
    }

    private editableParagraph(number: number): Element {
        const paragraph = this.paragraphs.at(number - 1);
        if (paragraph === undefined) return fail(`абзац ${String(number)} не найден`);
        if (this.deleted.has(paragraph)) {
            return fail(`абзац ${String(number)} уже удалён в этой пачке`);
        }
        if (!isEditableParagraph(paragraph)) {
            return fail(`абзац ${String(number)} нельзя править (${LOCKED_REASON})`);
        }
        return paragraph;
    }

    private make(name: string): Element {
        return this.document.createElementNS(NS.w, `${this.body.prefix ?? 'w'}:${name}`);
    }

    private fingerprint(run: Element): string {
        const properties = OoxmlDom.child(run, 'w', 'rPr');
        return properties === undefined ? '' : this.serializer.serializeToString(properties);
    }

    /** Переписывает содержимое фрагмента: `w:rPr` остаётся, переводы строк и табуляции становятся `w:br` и `w:tab`. */
    private setRunText(run: Element, text: string): void {
        for (const child of OoxmlDom.children(run)) {
            if (!OoxmlDom.isElement(child, 'w', 'rPr')) run.removeChild(child);
        }
        for (const piece of text.split(/(\n|\t)/)) {
            if (piece === '') continue;
            if (piece === '\n') run.appendChild(this.make('br'));
            else if (piece === '\t') run.appendChild(this.make('tab'));
            else {
                const t = this.make('t');
                t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
                t.appendChild(this.document.createTextNode(piece));
                run.appendChild(t);
            }
        }
    }

    private setParagraphText(paragraph: Element, text: string, label: string): void {
        const runs = plainRuns(paragraph);
        const withText = runs.filter((run) => runText(run).length > 0);
        if (new Set(withText.map((run) => this.fingerprint(run))).size > 1) {
            this.warnings.push(
                `${label}: оформление внутри абзаца было разным, новый текст получил оформление начала абзаца`,
            );
        }
        let first = runs.at(0);
        if (first === undefined) {
            first = this.make('r');
            const markProperties = pPrOf(paragraph);
            const rPr = markProperties && OoxmlDom.child(markProperties, 'w', 'rPr');
            if (rPr !== undefined) first.appendChild(cloneElement(rPr));
            paragraph.appendChild(first);
        }
        this.setRunText(first, text);
        for (const run of runs.slice(1)) run.parentNode?.removeChild(run);
    }

    private insertParagraphAfter(sample: Element, text: string): void {
        const created = this.make('p');
        const properties = pPrOf(sample);
        if (properties !== undefined) {
            const copy = cloneElement(properties);
            for (const section of OoxmlDom.children(copy, 'w', 'sectPr')) copy.removeChild(section);
            created.appendChild(copy);
        }
        const run = this.make('r');
        const sampleRun = plainRuns(sample).at(0);
        const rPr =
            (sampleRun && OoxmlDom.child(sampleRun, 'w', 'rPr')) ??
            (properties && OoxmlDom.child(properties, 'w', 'rPr'));
        if (rPr !== undefined) run.appendChild(cloneElement(rPr));
        this.setRunText(run, text);
        created.appendChild(run);
        const anchor = this.lastInserted.get(sample) ?? sample;
        anchor.parentNode?.insertBefore(created, anchor.nextSibling);
        this.lastInserted.set(sample, created);
    }

    private setTableCell(operation: Extract<DocxEditOperation, { type: 'set_table_cell' }>): void {
        const { table, row, column } = operation;
        const tbl = this.tables.at(table - 1);
        if (tbl === undefined) return fail(`таблица ${String(table)} не найдена`);
        const tr = OoxmlDom.children(tbl, 'w', 'tr').at(row - 1);
        if (tr === undefined)
            return fail(`строка ${String(row)} не найдена в таблице ${String(table)}`);

        const trPr = OoxmlDom.child(tr, 'w', 'trPr');
        const before = trPr && OoxmlDom.child(trPr, 'w', 'gridBefore');
        let start = 1 + (before === undefined ? 0 : spanOf(before));
        let cell: Element | undefined;
        for (const tc of OoxmlDom.children(tr, 'w', 'tc')) {
            const tcPr = OoxmlDom.child(tc, 'w', 'tcPr');
            const span = spanOf(tcPr && OoxmlDom.child(tcPr, 'w', 'gridSpan'));
            if (column === start) {
                cell = tc;
                break;
            }
            if (column > start && column < start + span) {
                return fail(
                    `столбец ${String(column)} внутри объединённой ячейки, которая начинается со столбца ${String(start)}`,
                );
            }
            start += span;
        }
        if (cell === undefined) {
            return fail(
                `столбец ${String(column)} не найден в строке ${String(row)} таблицы ${String(table)}`,
            );
        }
        const cellParagraphs = paragraphsOf(cell);
        const first = cellParagraphs.at(0);
        const rest = cellParagraphs.slice(1);
        const label = `таблица ${String(table)}, строка ${String(row)}, столбец ${String(column)}`;
        if (first === undefined || !cellParagraphs.every((p) => isEditableParagraph(p))) {
            return fail(`ячейка (${label}) нельзя править (${LOCKED_REASON})`);
        }
        this.setParagraphText(first, operation.text, label);
        for (const paragraph of rest) cell.removeChild(paragraph);
    }

    private replaceText(operation: Extract<DocxEditOperation, { type: 'replace_text' }>): void {
        const { find, replace } = operation;
        let total = 0;
        let locked = 0;
        const handle = (paragraph: Element, label: string): void => {
            if (isEditableParagraph(paragraph)) {
                total += this.replaceInParagraph(paragraph, find, replace, label);
            } else {
                const skipped = occurrences(
                    plainRuns(paragraph).map(runText).join(''),
                    find,
                ).length;
                if (skipped > 0) {
                    locked += skipped;
                    this.warnings.push(
                        `${label}: не заменено вхождений — ${String(skipped)} (${LOCKED_REASON})`,
                    );
                }
            }
        };
        if (operation.scope === 'paragraph') {
            const number = operation.paragraph ?? 0;
            handle(this.editableParagraph(number), `абзац ${String(number)}`);
        } else {
            this.paragraphs.forEach((paragraph, index) => {
                if (!this.deleted.has(paragraph)) handle(paragraph, `абзац ${String(index + 1)}`);
            });
            this.tables.forEach((tbl, tableIndex) => {
                OoxmlDom.children(tbl, 'w', 'tr').forEach((tr, rowIndex) => {
                    this.eachCellParagraph(tr, (paragraph, column) => {
                        handle(
                            paragraph,
                            `таблица ${String(tableIndex + 1)}, строка ${String(rowIndex + 1)}, столбец ${String(column)}`,
                        );
                    });
                });
            });
        }
        if (total === 0) {
            fail(
                locked > 0
                    ? `фраза «${find}» найдена только в абзацах, которые нельзя править (${LOCKED_REASON})`
                    : `фраза «${find}» не найдена`,
            );
        }
        this.replacements += total;
    }

    private eachCellParagraph(
        tr: Element,
        visit: (paragraph: Element, column: number) => void,
    ): void {
        const trPr = OoxmlDom.child(tr, 'w', 'trPr');
        const before = trPr && OoxmlDom.child(trPr, 'w', 'gridBefore');
        let column = 1 + (before === undefined ? 0 : spanOf(before));
        for (const tc of OoxmlDom.children(tr, 'w', 'tc')) {
            const tcPr = OoxmlDom.child(tc, 'w', 'tcPr');
            for (const paragraph of paragraphsOf(tc)) visit(paragraph, column);
            column += spanOf(tcPr && OoxmlDom.child(tcPr, 'w', 'gridSpan'));
        }
    }

    /** Замена в абзаце по фрагментам: совпадение через границу фрагментов сливает их в первый. */
    private replaceInParagraph(
        paragraph: Element,
        find: string,
        replace: string,
        label: string,
    ): number {
        const runs = plainRuns(paragraph);
        const texts = runs.map(runText);
        const starts: number[] = [];
        let offset = 0;
        for (const text of texts) {
            starts.push(offset);
            offset += text.length;
        }
        const matches = occurrences(texts.join(''), find);
        if (matches.length === 0) return 0;

        const changed = new Set<number>();
        const removed = new Set<number>();
        let mixed = false;
        const runAt = (position: number): number => {
            let index = 0;
            while (index + 1 < runs.length && starts[index + 1] <= position) index += 1;
            return index;
        };
        for (const start of [...matches].reverse()) {
            const end = start + find.length;
            const first = runAt(start);
            const last = runAt(end - 1);
            texts[first] =
                texts[first].slice(0, start - starts[first]) +
                replace +
                texts[last].slice(end - starts[last]);
            changed.add(first);
            for (let index = first + 1; index <= last; index += 1) {
                removed.add(index);
                if (this.fingerprint(runs[index]) !== this.fingerprint(runs[first])) mixed = true;
            }
        }
        for (const index of changed) this.setRunText(runs[index], texts[index]);
        for (const index of removed) runs[index].parentNode?.removeChild(runs[index]);
        if (mixed) {
            this.warnings.push(
                `${label}: фраза проходила через фрагменты с разным оформлением, результат получил оформление первого фрагмента`,
            );
        }
        return matches.length;
    }
}

function cloneElement(element: Element): Element {
    const copy = element.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Не удалось скопировать элемент');
    return copy;
}

function pPrOf(paragraph: Element): Element | undefined {
    return OoxmlDom.child(paragraph, 'w', 'pPr');
}

function spanOf(element: Element | undefined): number {
    const raw = element && OoxmlDom.attr(element, 'w', 'val');
    const span = raw === undefined ? 1 : Number.parseInt(raw, 10);
    return Number.isInteger(span) && span > 0 ? span : 1;
}

/** Непересекающиеся вхождения `find` (с учётом регистра), позиции начала. */
function occurrences(text: string, find: string): number[] {
    const result: number[] = [];
    for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + find.length)) {
        result.push(at);
    }
    return result;
}

/** Текстовые фрагменты абзаца в порядке документа: только «чистый текст», без рисунков и текстовых рамок. */
function plainRuns(paragraph: Element): Element[] {
    const result: Element[] = [];
    const walk = (node: Element): void => {
        for (const child of OoxmlDom.children(node)) {
            if (OoxmlDom.isElement(child, 'w', 'r')) {
                if (isPlainRun(child)) result.push(child);
            } else if (
                !OPAQUE.has(child.localName ?? '') &&
                !OoxmlDom.isElement(child, 'w', 'pPr')
            ) {
                walk(child);
            }
        }
    };
    walk(paragraph);
    return result;
}

function isPlainRun(run: Element): boolean {
    return OoxmlDom.children(run).every((child) => {
        if (child.namespaceURI !== NS.w || !PLAIN_RUN_CHILDREN.has(child.localName ?? '')) {
            return false;
        }
        // Разрыв страницы или колонки нельзя превращать в текст.
        return (
            !OoxmlDom.isElement(child, 'w', 'br') ||
            ['textWrapping', undefined].includes(OoxmlDom.attr(child, 'w', 'type'))
        );
    });
}

function runText(run: Element): string {
    return OoxmlDom.children(run)
        .map((child) => {
            if (OoxmlDom.isElement(child, 'w', 't')) return child.textContent ?? '';
            if (OoxmlDom.isElement(child, 'w', 'tab')) return '\t';
            if (OoxmlDom.isElement(child, 'w', 'br') || OoxmlDom.isElement(child, 'w', 'cr')) {
                return '\n';
            }
            return '';
        })
        .join('');
}
