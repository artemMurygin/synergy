import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import { OoxmlValidatorPort } from '../domain/ports/ooxml-validator.port';
import type { OoxmlProblem } from '../domain/ooxml-problem';
import { childElements, parseXml } from './ooxml-xml';
import { assertZipWithinLimits } from './zip-guard';

const MAX_XML_BYTES = 50 * 1024 * 1024;
const MAX_ADDRESSES_IN_DETAIL = 5;
const CONTENT_TYPES = '[Content_Types].xml';
const ROOT_RELS = '_rels/.rels';
const MAIN_PART = { xlsx: 'xl/workbook.xml', docx: 'word/document.xml' } as const;
const CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
const CELL_REF = /\br="([^"]+)"/;
const FORMULA = /<f[\s>/]/;
const NON_EMPTY_VALUE = /<v(?:\s[^>]*)?>[^<]+<\/v>/;
const ANY_VALUE = /<v(?:\s[^>]*)?\/?>/;
const STRING_TYPE = /\bt="str"/;

/** Структурная проверка OOXML-пакета (без XSD): ZIP, обязательные части, связи, разбор XML, формулы без значений. */
@Injectable()
export class OoxmlPackageValidator extends OoxmlValidatorPort {
    async validate(
        data: Buffer,
        kind: 'xlsx' | 'docx',
        ignoreCells: string[] = [],
    ): Promise<OoxmlProblem[]> {
        let zip: JSZip;
        try {
            assertZipWithinLimits(data);
            zip = await JSZip.loadAsync(data);
        } catch {
            return [{ kind: 'not-zip', detail: 'файл не является корректным ZIP-архивом' }];
        }

        const problems: OoxmlProblem[] = [];
        const main = MAIN_PART[kind];
        for (const required of [CONTENT_TYPES, ROOT_RELS, main]) {
            if (zip.file(required) === null) {
                problems.push({
                    kind: 'missing-part',
                    detail: `нет обязательной части ${required}`,
                });
            }
        }

        const texts = new Map<string, string>();
        for (const name of Object.keys(zip.files)) {
            const entry = zip.files[name];
            if (entry.dir || !(name.endsWith('.xml') || name.endsWith('.rels'))) continue;
            const buffer = await entry.async('nodebuffer');
            if (buffer.length > MAX_XML_BYTES) {
                problems.push({ kind: 'bad-xml', detail: `${name}: XML слишком большой` });
                continue;
            }
            const text = buffer.toString('utf8');
            try {
                parseXml(text);
                texts.set(name, text);
            } catch (error) {
                const reason = error instanceof Error ? error.message : 'не разбирается';
                problems.push({ kind: 'bad-xml', detail: `${name}: ${reason}` });
            }
        }

        for (const rels of Object.keys(zip.files).filter((n) => n.endsWith('.rels'))) {
            const text = texts.get(rels);
            if (text === undefined) continue;
            for (const target of internalTargets(rels, text)) {
                if (zip.file(target) === null) {
                    problems.push({
                        kind: 'missing-part',
                        detail: `нет части ${target}, на которую ссылается ${rels}`,
                    });
                }
            }
        }

        if (kind === 'xlsx' && problems.length === 0) {
            const formulas = uncalculated(texts, new Set(ignoreCells));
            if (formulas.length > 0) {
                const sample = formulas.slice(0, MAX_ADDRESSES_IN_DETAIL).join(', ');
                problems.push({
                    kind: 'uncalculated-formulas',
                    detail: `${String(formulas.length)} ячеек без значений, например ${sample}`,
                });
            }
        }
        return problems;
    }
}

/** Цели внутренних связей файла `.rels` как полные пути частей пакета. */
function internalTargets(relsPath: string, xml: string): string[] {
    const sourceDir = relsPath.includes('_rels/')
        ? relsPath.slice(0, relsPath.lastIndexOf('_rels/'))
        : '';
    const targets: string[] = [];
    for (const rel of childElements(parseXml(xml), 'Relationship')) {
        const target = rel.attrs.Target;
        if (target === undefined || rel.attrs.TargetMode === 'External') continue;
        targets.push(resolvePath(sourceDir, target));
    }
    return targets;
}

function resolvePath(baseDir: string, target: string): string {
    const parts = target.startsWith('/') ? [] : baseDir.split('/').filter((p) => p !== '');
    for (const segment of target.split('/')) {
        if (segment === '' || segment === '.') continue;
        if (segment === '..') parts.pop();
        else parts.push(segment);
    }
    return parts.join('/');
}

/** Адреса `Лист!B5` ячеек с `<f>` без `<v>`, кроме исключённых. */
function uncalculated(texts: Map<string, string>, ignore: Set<string>): string[] {
    const found: string[] = [];
    const sheets = sheetFiles(texts);
    for (const [path, sheetName] of sheets) {
        const xml = texts.get(path);
        if (xml === undefined) continue;
        for (const match of xml.matchAll(CELL)) {
            const inner = match.at(2);
            if (inner === undefined || !FORMULA.test(inner) || hasValue(match[1], inner)) continue;
            const ref = CELL_REF.exec(match[1])?.[1];
            if (ref === undefined) continue;
            const address = `${sheetName}!${ref}`;
            if (!ignore.has(address)) found.push(address);
        }
    }
    return found;
}

/**
 * openpyxl пишет у каждой непересчитанной формулы пустой `<v/>`, поэтому пустое значение
 * считается вычисленным только у строкового результата (`t="str"`), как его пишут Excel и LibreOffice.
 */
function hasValue(cellAttrs: string, inner: string): boolean {
    if (NON_EMPTY_VALUE.test(inner)) return true;
    return STRING_TYPE.test(cellAttrs) && ANY_VALUE.test(inner);
}

/** Путь части листа -> имя листа по workbook.xml и его связям. */
function sheetFiles(texts: Map<string, string>): Map<string, string> {
    const result = new Map<string, string>();
    const workbook = texts.get(MAIN_PART.xlsx);
    const rels = texts.get('xl/_rels/workbook.xml.rels');
    if (workbook === undefined || rels === undefined) return result;
    const pathById = new Map<string, string>();
    for (const rel of childElements(parseXml(rels), 'Relationship')) {
        const id = rel.attrs.Id;
        const target = rel.attrs.Target;
        if (id !== undefined && target !== undefined) pathById.set(id, resolvePath('xl/', target));
    }
    const sheets = childElements(parseXml(workbook), 'sheets').at(0);
    for (const sheet of sheets === undefined ? [] : childElements(sheets, 'sheet')) {
        const id = sheet.attrs['r:id'];
        const name = sheet.attrs.name;
        const path = id === undefined ? undefined : pathById.get(id);
        if (path !== undefined && name !== undefined) result.set(path, name);
    }
    return result;
}
