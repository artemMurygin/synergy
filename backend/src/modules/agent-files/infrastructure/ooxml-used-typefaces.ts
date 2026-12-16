import JSZip from 'jszip';
import { UsedTypefacesPort } from '../domain/ports/used-typefaces.port';
import { type OfficeFileKind } from '../domain/verification/office-file-kind';

const TYPEFACE_PATTERNS: Record<OfficeFileKind, { files: RegExp; attr: RegExp }> = {
    presentation: {
        files: /^ppt\/.+\.xml$/,
        attr: /<a:(?:latin|ea|cs)\b[^>]*\btypeface="([^"]+)"/g,
    },
    document: {
        files: /^word\/.+\.xml$/,
        attr: /<w:rFonts\b[^>]*?\bw:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"/g,
    },
    spreadsheet: {
        files: /^xl\/styles\.xml$/,
        attr: /<font\b[^>]*>[\s\S]*?<name\b[^>]*\bval="([^"]+)"/g,
    },
};

/** Читает имена шрифтов из XML-частей OOXML-архива; архив не читается — пустой список. */
export class OoxmlUsedTypefaces extends UsedTypefacesPort {
    async list(input: { file: Buffer; kind: OfficeFileKind }): Promise<string[]> {
        const pattern = TYPEFACE_PATTERNS[input.kind];
        try {
            const zip = await JSZip.loadAsync(input.file);
            const names = new Set<string>();
            for (const entry of zip.file(pattern.files)) {
                const xml = await entry.async('string');
                for (const match of xml.matchAll(pattern.attr)) {
                    names.add(match[1]);
                }
            }
            return [...names];
        } catch {
            return [];
        }
    }
}
