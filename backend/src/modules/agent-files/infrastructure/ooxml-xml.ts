export interface XmlElement {
    name: string;
    attrs: Partial<Record<string, string>>;
    children: (XmlElement | string)[];
}

const MAX_DEPTH = 100;
const TOKEN =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([^\s>/]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/gy;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Минимальный разбор XML для OOXML: без внешних сущностей, с лимитом вложенности. Ошибка структуры -> Error. */
/** Группа регулярного выражения; несработавшая необязательная группа — undefined. */
function groupOf(match: RegExpExecArray, index: number): string | undefined {
    return match[index];
}

export function parseXml(xml: string): XmlElement {
    const root: XmlElement = { name: '#root', attrs: {}, children: [] };
    const stack: XmlElement[] = [root];
    TOKEN.lastIndex = 0;
    let pos = 0;
    while (pos < xml.length) {
        TOKEN.lastIndex = pos;
        const match = TOKEN.exec(xml);
        if (match === null) throw new Error('Некорректный XML');
        pos = TOKEN.lastIndex;
        const [cdata, closing, name, rawAttrs, selfClosing, text] = [1, 2, 3, 4, 5, 6].map(
            (index) => groupOf(match, index),
        );
        const top = stack[stack.length - 1];
        if (cdata !== undefined) top.children.push(cdata);
        else if (text !== undefined) top.children.push(decodeEntities(text));
        else if (name !== undefined) {
            if (closing === '/') {
                if (stack.length === 1 || top.name !== name) throw new Error('Некорректный XML');
                stack.pop();
            } else {
                const element: XmlElement = {
                    name,
                    attrs: parseAttrs(rawAttrs ?? ''),
                    children: [],
                };
                top.children.push(element);
                if (selfClosing !== '/') {
                    if (stack.length > MAX_DEPTH) throw new Error('Слишком глубокая вложенность');
                    stack.push(element);
                }
            }
        }
    }
    if (stack.length !== 1) throw new Error('Некорректный XML');
    const first = root.children.find((c): c is XmlElement => typeof c !== 'string');
    if (first === undefined) throw new Error('Некорректный XML');
    return first;
}

export function childElements(element: XmlElement, name?: string): XmlElement[] {
    return element.children.filter(
        (c): c is XmlElement => typeof c !== 'string' && (name === undefined || c.name === name),
    );
}

export function firstChild(element: XmlElement, name: string): XmlElement | undefined {
    return childElements(element, name)[0];
}

function parseAttrs(raw: string): Partial<Record<string, string>> {
    const attrs: Partial<Record<string, string>> = {};
    for (const m of raw.matchAll(ATTR)) {
        const groups: readonly (string | undefined)[] = [...m];
        const value = groups[2] ?? groups[3] ?? '';
        attrs[m[1]] = decodeEntities(value);
    }
    return attrs;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(text: string): string {
    if (!text.includes('&')) return text;
    return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, body: string) => {
        if (body.startsWith('#')) {
            const code =
                body[1] === 'x'
                    ? Number.parseInt(body.slice(2), 16)
                    : Number.parseInt(body.slice(1), 10);
            return Number.isInteger(code) && code > 0 && code <= 0x10ffff
                ? String.fromCodePoint(code)
                : '';
        }
        return NAMED[body] ?? whole;
    });
}
