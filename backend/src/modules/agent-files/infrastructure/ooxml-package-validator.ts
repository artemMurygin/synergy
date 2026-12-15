import { Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import { OoxmlValidatorPort } from '../domain/ports/ooxml-validator.port';
import { OoxmlStructureIssue, type DocumentIssue } from '../domain/verification/document-issue';
import type { OfficeFileKind } from '../domain/verification/office-file-kind';
import { childElements, parseXml } from './ooxml-xml';
import { assertZipWithinLimits } from './zip-guard';

const MAX_XML_BYTES = 50 * 1024 * 1024;
const CONTENT_TYPES = '[Content_Types].xml';
const ROOT_RELS = '_rels/.rels';
const MAIN_PART: Readonly<Record<OfficeFileKind, string>> = {
    spreadsheet: 'xl/workbook.xml',
    document: 'word/document.xml',
    presentation: 'ppt/presentation.xml',
};

/** Структурная проверка OOXML-пакета (без XSD): архив, обязательные части, внутренние связи, разбор XML. */
@Injectable()
export class OoxmlPackageValidator extends OoxmlValidatorPort {
    async validate(input: { file: Buffer; kind: OfficeFileKind }): Promise<DocumentIssue[]> {
        let zip: JSZip;
        try {
            assertZipWithinLimits(input.file);
            zip = await JSZip.loadAsync(input.file);
        } catch {
            return [OoxmlStructureIssue.of('файл не является корректным архивом OOXML')];
        }

        const reasons: string[] = [];
        for (const required of [CONTENT_TYPES, ROOT_RELS, MAIN_PART[input.kind]]) {
            if (zip.file(required) === null) reasons.push(`нет обязательной части ${required}`);
        }

        const texts = new Map<string, string>();
        for (const [name, entry] of Object.entries(zip.files)) {
            if (entry.dir || !(name.endsWith('.xml') || name.endsWith('.rels'))) continue;
            const buffer = await entry.async('nodebuffer');
            if (buffer.length > MAX_XML_BYTES) {
                reasons.push(`${name}: XML слишком большой`);
                continue;
            }
            const text = buffer.toString('utf8');
            try {
                parseXml(text);
                texts.set(name, text);
            } catch (error) {
                const why = error instanceof Error ? error.message : 'не разбирается';
                reasons.push(`${name}: XML не разбирается (${why})`);
            }
        }

        for (const [rels, text] of texts) {
            if (!rels.endsWith('.rels')) continue;
            for (const target of internalTargets(rels, text)) {
                if (zip.file(target) === null) {
                    reasons.push(`нет части ${target}, на которую ссылается ${rels}`);
                }
            }
        }
        return reasons.map((reason) => OoxmlStructureIssue.of(reason));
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
