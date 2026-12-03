/** Общие помощники DOM для разделов редактора: только `textContent`, без `innerHTML`. */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
    'chevron-right': [['path', { d: 'm9 18 6-6-6-6' }]],
    'chevron-down': [['path', { d: 'm6 9 6 6 6-6' }]],
    plus: [['path', { d: 'M5 12h14' }], ['path', { d: 'M12 5v14' }]],
    x: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
    info: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'M12 16v-4' }], ['path', { d: 'M12 8h.01' }]],
    'trash-2': [
        ['path', { d: 'M3 6h18' }],
        ['path', { d: 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6' }],
        ['path', { d: 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2' }],
        ['line', { x1: 10, x2: 10, y1: 11, y2: 17 }],
        ['line', { x1: 14, x2: 14, y1: 11, y2: 17 }],
    ],
    'circle-alert': [
        ['circle', { cx: 12, cy: 12, r: 10 }],
        ['line', { x1: 12, x2: 12, y1: 8, y2: 12 }],
        ['line', { x1: 12, x2: 12.01, y1: 16, y2: 16 }],
    ],
    'triangle-alert': [
        ['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
        ['line', { x1: 12, x2: 12, y1: 9, y2: 13 }],
        ['line', { x1: 12, x2: 12.01, y1: 17, y2: 17 }],
    ],
    'arrow-up': [['path', { d: 'm5 12 7-7 7 7' }], ['path', { d: 'M12 19V5' }]],
    'arrow-down': [['path', { d: 'M12 5v14' }], ['path', { d: 'm19 12-7 7-7-7' }]],
    'refresh-cw': [
        ['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }],
        ['path', { d: 'M21 3v5h-5' }],
        ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }],
        ['path', { d: 'M8 16H3v5' }],
    ],
    search: [['circle', { cx: 11, cy: 11, r: 8 }], ['path', { d: 'm21 21-4.3-4.3' }]],
};

/** Элемент с классом и текстом. */
export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
}

/** Иконка lucide как `<span class="icon">`. */
export function icon(name, className = '') {
    const host = el('span', `icon ${className}`.trim());
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of ICONS[name] ?? []) {
        const node = document.createElementNS(SVG_NS, tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
        svg.append(node);
    }
    host.append(svg);
    return host;
}

/** Алиас `el` под имя, принятое в разделах «Организации» и «Справочники». */
export const make = el;

/** Кнопка: `variant` - `chip` (контурная) или `primary` (красная); `iconName` - иконка слева. */
export function button(label, { variant = 'primary', iconName, onClick } = {}) {
    const node = el('button', variant === 'chip' ? 'rt-chip' : 'rt-btn');
    node.type = 'button';
    if (iconName) node.append(icon(iconName));
    node.append(el('span', undefined, label));
    if (onClick) node.addEventListener('click', onClick);
    return node;
}

/** Ячейка строки таблицы: `width` - px, `null` - тянется; `end` - по правому краю. */
export function cell(width, { end = false, className = '' } = {}) {
    const node = el('div', ['rt-cell', width === null ? 'rt-fill' : '', end ? 'rt-end' : '', className].filter(Boolean).join(' '));
    if (width !== null && width !== undefined) node.style.width = `${width}px`;
    return node;
}

/** Строка заголовков: `[{ label?, width?, end? }]`. */
export function headRow(columns) {
    const row = el('div', 'rt-head');
    for (const column of columns) {
        const node = cell(column.width ?? null, { end: column.end });
        if (column.label) node.textContent = column.label;
        row.append(node);
    }
    return row;
}

/** Строка-примечание под таблицей с иконкой. */
export function footerNote(text) {
    const line = el('div', 'rt-footer-line');
    line.append(icon('info'), el('span', undefined, text));
    return line;
}

/** Ячейка «Изменено»: `{ author, when }` из `formatEdited`, `null` - «—». */
export function editedCell(edited) {
    if (!edited) return el('span', 'rt-dash', '—');
    const box = el('div', 'rt-edited');
    const line = el('div', 'rt-edited-line');
    line.append(el('span', 'rt-dot'), el('span', undefined, edited.author ?? '—'));
    box.append(line, el('span', 'rt-edited-time', edited.when));
    return box;
}

/** Подсветка поля с ошибкой; `message === null` снимает подсветку. */
export function markInvalid(input, message) {
    const invalid = message !== null && message !== undefined;
    input.classList.toggle('rt-invalid', invalid);
    if (invalid) {
        input.setAttribute('aria-invalid', 'true');
        input.title = String(message);
    } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('title');
    }
}

/** Поле поиска: `onChange(value)` на каждый ввод. */
export function searchField(placeholder, onChange) {
    const wrap = el('label', 'rt-search');
    const input = el('input', 'rt-search-input');
    input.type = 'search';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.addEventListener('input', () => onChange(input.value));
    wrap.append(icon('search'), input);
    return wrap;
}

/** Русское склонение: `plural(4, ['вариант', 'варианта', 'вариантов'])`. */
export function plural(n, forms) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (last === 1) return forms[0];
    if (last >= 2 && last <= 4) return forms[1];
    return forms[2];
}
