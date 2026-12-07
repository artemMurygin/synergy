import JSZip from 'jszip';
import { RecalcReport, type NotComputedFormula } from '../domain/recalc-report';
import { assertZipWithinLimits } from './zip-guard';

const UNSUPPORTED_FUNCTIONS =
    /_xlfn\.(?:_xlws\.)?(XLOOKUP|XMATCH|SORT|FILTER|UNIQUE|SEQUENCE|LET|LAMBDA)\b/i;
const EXTERNAL_REFERENCE = /\[\d+\]/;
const CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
const FORMULA = /<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/;
const SHEET_PART = /^xl\/worksheets\/[^/]+\.xml$/;

interface CachedValue {
    type: 'n' | 'str' | 'b' | 'e';
    value: string;
}

/**
 * Переносит значения формул из пересчитанной LibreOffice копии в исходный xlsx: у ячеек с `<f>`
 * обновляются `<v>` и `t`; остальные части архива остаются без изменений.
 */
export async function transferCachedValues(
    original: Buffer,
    recalculated: Buffer,
    maxLocations: number,
): Promise<{ data: Buffer; report: RecalcReport }> {
    assertZipWithinLimits(original);
    assertZipWithinLimits(recalculated);
    const originalZip = await JSZip.loadAsync(original);
    const recalculatedZip = await JSZip.loadAsync(recalculated);
    const originalSheets = await sheetParts(originalZip);
    const recalculatedSheets = await sheetParts(recalculatedZip);
    const sharedStrings = await readSharedStrings(recalculatedZip);

    const errors: Record<string, string[]> = {};
    const notComputed: NotComputedFormula[] = [];
    let totalFormulas = 0;

    for (const [sheetName, path] of originalSheets) {
        const sourceXml = await originalZip.file(path)?.async('string');
        const recalculatedPath = recalculatedSheets.get(sheetName);
        const recalculatedXml =
            recalculatedPath === undefined
                ? undefined
                : await recalculatedZip.file(recalculatedPath)?.async('string');
        if (sourceXml === undefined) continue;
        const values =
            recalculatedXml === undefined
                ? new Map<string, CachedValue>()
                : readCachedValues(recalculatedXml, sharedStrings);

        const updated = sourceXml.replace(
            CELL,
            (whole, attrs: string, inner: string | undefined) => {
                const formula = inner === undefined ? undefined : FORMULA.exec(inner)?.[0];
                if (inner === undefined || formula === undefined) return whole;
                totalFormulas += 1;
                const address = attribute(attrs, 'r');
                const cached = address === undefined ? undefined : values.get(address);
                if (address === undefined || cached === undefined) return whole;
                const location = `${sheetName}!${address}`;
                if (cached.type === 'e') {
                    const reason = notComputedReason(cached.value, formula);
                    if (reason === null) (errors[cached.value] ??= []).push(location);
                    else notComputed.push({ cell: location, reason });
                }
                return rebuildCell(attrs, inner, formula, cached);
            },
        );
        if (updated !== sourceXml) originalZip.file(path, updated);
    }

    const data = await originalZip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
    });
    return { data, report: RecalcReport.of({ totalFormulas, errors, notComputed }, maxLocations) };
}

function notComputedReason(errorValue: string, formulaXml: string): string | null {
    if (errorValue !== '#NAME?') return null;
    const formula = decodeXml(formulaXml.replace(/^<f\b[^>]*>|<\/f>$/g, ''));
    const unsupported = UNSUPPORTED_FUNCTIONS.exec(formula);
    if (unsupported !== null) {
        return `функция ${unsupported[1].toUpperCase()} не поддерживается движком пересчёта`;
    }
    if (EXTERNAL_REFERENCE.test(formula)) return 'ссылка на внешнюю книгу не пересчитывается';
    return null;
}

function rebuildCell(attrs: string, inner: string, formula: string, cached: CachedValue): string {
    const rest = inner
        .replace(formula, '')
        .replace(/<v\b[^>]*?(?:\/>|>[\s\S]*?<\/v>)/g, '')
        .replace(/<is\b[^>]*?(?:\/>|>[\s\S]*?<\/is>)/g, '');
    const cleanAttrs = attrs.replace(/\s+t\s*=\s*(?:"[^"]*"|'[^']*')/g, '').replace(/\s*\/$/, '');
    const typeAttr = cached.type === 'n' ? '' : ` t="${cached.type}"`;
    return `<c${cleanAttrs}${typeAttr}>${formula}<v>${encodeXml(cached.value)}</v>${rest}</c>`;
}

function readCachedValues(xml: string, sharedStrings: readonly string[]): Map<string, CachedValue> {
    const values = new Map<string, CachedValue>();
    for (const match of xml.matchAll(CELL)) {
        const attrs = match[1];
        const inner = match[2] as string | undefined;
        const address = attribute(attrs, 'r');
        if (address === undefined || inner === undefined) continue;
        const raw = /<v\b[^>]*?>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        const type = attribute(attrs, 't') ?? 'n';
        if (type === 'inlineStr') {
            const text = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
                .map((m) => m[1])
                .join('');
            values.set(address, { type: 'str', value: decodeXml(text) });
        } else if (raw === undefined) {
            if (type === 'str') values.set(address, { type: 'str', value: '' });
        } else if (type === 's') {
            values.set(address, { type: 'str', value: sharedStrings[Number(raw)] ?? '' });
        } else if (type === 'str' || type === 'b' || type === 'e') {
            values.set(address, { type, value: decodeXml(raw) });
        } else {
            values.set(address, { type: 'n', value: decodeXml(raw) });
        }
    }
    return values;
}

async function readSharedStrings(zip: JSZip): Promise<string[]> {
    const xml = await zip.file('xl/sharedStrings.xml')?.async('string');
    if (xml === undefined) return [];
    return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((si) =>
        decodeXml([...si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')),
    );
}

/** Имя листа -> путь части (`xl/worksheets/sheetN.xml`) по workbook.xml и его связям. */
async function sheetParts(zip: JSZip): Promise<Map<string, string>> {
    const workbook = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
    const rels = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
    const targets = new Map<string, string>();
    for (const rel of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
        const id = attribute(rel[1], 'Id');
        const target = attribute(rel[1], 'Target');
        if (id !== undefined && target !== undefined) targets.set(id, target);
    }
    const result = new Map<string, string>();
    for (const sheet of workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
        const name = attribute(sheet[1], 'name');
        const id = attribute(sheet[1], 'r:id');
        const target = id === undefined ? undefined : targets.get(id);
        if (name === undefined || target === undefined) continue;
        const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
        if (SHEET_PART.test(path)) result.set(name, path);
    }
    return result;
}

function attribute(attrs: string, name: string): string | undefined {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
    const raw = match?.[1] ?? match?.[2];
    return raw === undefined ? undefined : decodeXml(raw);
}

function decodeXml(text: string): string {
    return text.replace(
        /&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g,
        (whole, body: string) => {
            if (body.startsWith('#')) {
                const code =
                    body[1] === 'x'
                        ? Number.parseInt(body.slice(2), 16)
                        : Number.parseInt(body.slice(1), 10);
                return Number.isInteger(code) && code > 0 && code <= 0x10ffff
                    ? String.fromCodePoint(code)
                    : whole;
            }
            return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[body] ?? whole;
        },
    );
}

function encodeXml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
