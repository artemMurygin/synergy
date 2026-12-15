import type { Element } from '@xmldom/xmldom';
import { NS, OoxmlDom } from './ooxml-dom';

/** Элементы абзаца, внутри которых текст нельзя переписывать: поля, ревизии, элементы управления. */
const LOCKING = new Set([
    'fldSimple',
    'fldChar',
    'instrText',
    'ins',
    'del',
    'moveFrom',
    'moveTo',
    'sdt',
]);

/** Все потомки элемента в порядке документа. */
export function descendants(element: Element): Element[] {
    const result: Element[] = [];
    const walk = (node: Element): void => {
        for (const child of OoxmlDom.children(node)) {
            result.push(child);
            walk(child);
        }
    };
    walk(element);
    return result;
}

/** Абзац без полей, ревизий и вложенных элементов управления: его текст можно править. */
export function isEditableParagraph(paragraph: Element): boolean {
    return descendants(paragraph).every(
        (element) => element.namespaceURI !== NS.w || !LOCKING.has(element.localName ?? ''),
    );
}

/** Абзацы верхнего уровня контейнера (`w:body`, `w:tc`) в порядке документа. */
export function paragraphsOf(container: Element): Element[] {
    return OoxmlDom.children(container, 'w', 'p');
}
