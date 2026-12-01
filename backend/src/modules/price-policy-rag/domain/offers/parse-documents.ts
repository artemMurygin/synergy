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

// Подпись документа от ссылки отделяет только http/https; другие схемы и «MBA:Менеджмент» - обычный текст.
const LINK_TOKEN = /^https?:\/\/\S+$/i;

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
    for (const line of value.split(/\r?\n/)) {
        let hasLink = false;
        for (const token of line.split(/\s+/).filter(Boolean)) {
            if (!LINK_TOKEN.test(token)) {
                label.push(token);
                continue;
            }
            const raw = token.replace(/[.,;)]+$/, '');
            const note = cleanLabel(label) || null;
            label = [];
            hasLink = true;
            entries.push(
                isSafeDocumentUrl(raw) ? { note, url: raw } : { note: note ?? raw, url: null },
            );
        }
        // Хвост на строке ссылки («… Скачать УП») - не документ и не подпись следующей ссылки.
        if (hasLink) label = [];
    }
    const rest = cleanLabel(label);
    // Текст после ссылок на своей строке («Заочно: план в разработке») - документ без адреса, повтор подписи - нет.
    if (rest && !entries.some((entry) => entry.note === rest))
        entries.push({ note: rest, url: null });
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
