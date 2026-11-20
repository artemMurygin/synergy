import JSZip from 'jszip';
import { parseLocation, type InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';

const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&apos;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>' };

function attribute(tag: string, name: string): string | undefined {
    const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.at(1);
    return value?.replace(/&(?:amp|apos|quot|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity);
}

async function sheetFiles(zip: JSZip): Promise<Map<string, string>> {
    const workbook = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
    const rels = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
    const targets = new Map<string, string>();
    for (const tag of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
        const id = attribute(tag, 'Id');
        const target = attribute(tag, 'Target');
        if (id !== undefined && target !== undefined) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
    const files = new Map<string, string>();
    for (const tag of workbook.match(/<sheet\b[^>]*>/g) ?? []) {
        const name = attribute(tag, 'name');
        const file = targets.get(attribute(tag, 'r:id') ?? '');
        if (name !== undefined && file !== undefined) files.set(name, file);
    }
    return files;
}

/**
 * Внутренние гиперссылки всех листов xlsx-выгрузки (атрибут `location`). В отличие от `readInternalLinks`
 * из sheets-qa имена не обрезаются: ссылка на «МБ ПО » (с пробелом, D11) не должна превращаться в ссылку на
 * «МБ ПО». `sheetName` переводит имя листа xlsx в имя Google (`БАКСПЦ` -> `БАК/СПЦ`), `gids` — id листов
 * по метаданным книги.
 */
export async function readXlsxLinks(
    data: Buffer | ArrayBuffer,
    gids: Readonly<Partial<Record<string, string>>>,
    sheetName: (xlsxName: string) => string = (name) => name,
): Promise<InternalLink[]> {
    const zip = await JSZip.loadAsync(data);
    const links: InternalLink[] = [];
    for (const [name, path] of await sheetFiles(zip)) {
        const xml = (await zip.file(path)?.async('string')) ?? '';
        for (const tag of xml.match(/<hyperlink\b[^>]*>/g) ?? []) {
            const ref = /^([A-Z]+)(\d+)/.exec(attribute(tag, 'ref') ?? '');
            const location = attribute(tag, 'location');
            const target = location === undefined ? undefined : parseLocation(location, gids);
            if (!ref || target === undefined) continue;
            links.push({
                sheet: sheetName(name),
                column: ref[1],
                row: Number(ref[2]),
                targetSheet: target.sheet,
                targetRow: target.row,
            });
        }
    }
    return links;
}

/** Гиперссылка ячейки: внешняя (`url`) или внутренняя (`location`, как в атрибуте xlsx). */
export interface CellHyperlink {
    /** Имя листа как в Google. */
    readonly sheet: string;
    /** A1-адрес ячейки (`H29`). */
    readonly cell: string;
    readonly url?: string;
    readonly location?: string;
}

function relsPathOf(sheetPath: string): string {
    const at = sheetPath.lastIndexOf('/');
    return `${sheetPath.slice(0, at)}/_rels/${sheetPath.slice(at + 1)}.rels`;
}

/**
 * Все гиперссылки ячеек xlsx-выгрузки: внешние (`r:id` -> Target связи листа) и внутренние (`location`).
 * Нужны агенту извлечения (ссылки на учебные планы, МБ) и для переноса ссылок в сводную таблицу.
 */
export async function readXlsxHyperlinks(
    data: Buffer | ArrayBuffer,
    sheetName: (xlsxName: string) => string = (name) => name,
): Promise<CellHyperlink[]> {
    const zip = await JSZip.loadAsync(data);
    const result: CellHyperlink[] = [];
    for (const [name, path] of await sheetFiles(zip)) {
        const xml = (await zip.file(path)?.async('string')) ?? '';
        const tags = xml.match(/<hyperlink\b[^>]*>/g) ?? [];
        if (tags.length === 0) continue;
        const rels = (await zip.file(relsPathOf(path))?.async('string')) ?? '';
        const targets = new Map<string, string>();
        for (const tag of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
            const id = attribute(tag, 'Id');
            const target = attribute(tag, 'Target');
            if (id !== undefined && target !== undefined) targets.set(id, target);
        }
        for (const tag of tags) {
            const ref = /^[A-Z]+\d+/.exec(attribute(tag, 'ref') ?? '')?.at(0);
            if (ref === undefined) continue;
            const url = targets.get(attribute(tag, 'r:id') ?? '');
            const location = attribute(tag, 'location');
            if (url === undefined && location === undefined) continue;
            result.push({ sheet: sheetName(name), cell: ref, ...(url === undefined ? {} : { url }), ...(location === undefined ? {} : { location }) });
        }
    }
    return result;
}

/** Внутренняя ссылка xlsx как URL Google-таблицы: `'МБ СПО'!18:18` -> `.../edit#gid=<gid>&range=18:18`. */
export function internalLinkUrl(spreadsheetId: string, location: string, gidOf: (sheet: string) => number | undefined): string | undefined {
    const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
    if (/^#?gid=\d+/.test(location)) return `${base}#${location.replace(/^#/, '')}`;
    const named = /^'((?:[^']|'')+)'!(.+)$/.exec(location) ?? /^([^'!]+)!(.+)$/.exec(location);
    if (!named) return undefined;
    const gid = gidOf(named[1].replace(/''/g, "'"));
    return gid === undefined ? undefined : `${base}#gid=${gid}&range=${named[2]}`;
}
