import {
    isSafeDocumentUrl,
    type CatalogDocument,
    type CatalogDocumentKind,
} from './catalog-document';

/** Сырые значения колонок документов записи. */
export interface RawDocuments {
    readonly curriculum?: string | null;
    readonly productPresentation?: string | null;
    readonly qualificationCurriculum?: string | null;
    readonly qualificationPresentation?: string | null;
}

const SOURCES: readonly {
    key: keyof RawDocuments;
    kind: CatalogDocumentKind;
    title: string;
}[] = [
    { key: 'curriculum', kind: 'curriculum', title: 'Учебный план' },
    { key: 'productPresentation', kind: 'product_presentation', title: 'Презентация' },
    {
        key: 'qualificationCurriculum',
        kind: 'qualification_curriculum',
        title: 'Квалификация: учебный план',
    },
    {
        key: 'qualificationPresentation',
        kind: 'qualification_presentation',
        title: 'Квалификация: презентация',
    },
];

// Токен со схемой (латиница): https://…, javascript:… Подпись «Банковское дело:» не подходит.
const LINK_TOKEN = /^[a-z][a-z0-9+.-]*:\S+$/i;

function cleanLabel(parts: readonly string[]): string {
    return parts
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/[\s:;\-–—]+$/u, '')
        .trim();
}

interface Entry {
    readonly note: string | null;
    readonly url: string | null;
}

function parseValue(value: string): Entry[] {
    const entries: Entry[] = [];
    let label: string[] = [];
    const flushText = (): void => {
        const text = cleanLabel(label);
        // Хвост после последней ссылки («Скачать УП») - не документ: текстом отдаётся только значение без адреса.
        if (text && entries.length === 0) entries.push({ note: text, url: null });
        label = [];
    };
    for (const line of value.split(/\r?\n/)) {
        for (const token of line.split(/\s+/).filter(Boolean)) {
            if (!LINK_TOKEN.test(token)) {
                label.push(token);
                continue;
            }
            const raw = token.replace(/[.,;)]+$/, '');
            const note = cleanLabel(label) || null;
            label = [];
            if (isSafeDocumentUrl(raw)) entries.push({ note, url: raw });
            else entries.push({ note: note ?? raw, url: null });
        }
    }
    flushText();
    return entries;
}

/** D2: разбор текста колонок на документы; только http/https, дубли внутри вида убираются. */
export function parseDocuments(raw: RawDocuments): readonly CatalogDocument[] {
    const result: CatalogDocument[] = [];
    for (const { key, kind, title } of SOURCES) {
        const value = raw[key];
        if (value === null || value === undefined || value.trim() === '') continue;
        const seen = new Set<string>();
        for (const entry of parseValue(value)) {
            const id = entry.url ?? `text:${entry.note ?? ''}`;
            if (seen.has(id)) continue;
            seen.add(id);
            result.push({ kind, title, note: entry.note, url: entry.url });
        }
    }
    return result;
}
