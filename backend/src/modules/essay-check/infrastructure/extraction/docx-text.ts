import type { Readable } from 'node:stream';
import JSZip from 'jszip';
import { EssayFileUnreadableError } from '../../domain/errors';

const ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
};

function decodeEntities(value: string): string {
    return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, ent: string) => {
        if (ent.startsWith('#')) {
            const code =
                ent[1] === 'x' || ent[1] === 'X'
                    ? parseInt(ent.slice(2), 16)
                    : parseInt(ent.slice(1), 10);
            try {
                return String.fromCodePoint(code);
            } catch {
                return match;
            }
        }
        return ENTITIES[ent] ?? match;
    });
}

function paragraphText(paragraph: string): string {
    let out = '';
    const token =
        /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:tab\s*\/>|<w:br\s*\/>|<w:br\s[^>]*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = token.exec(paragraph)) !== null) {
        const tag = m[0];
        if (tag.startsWith('<w:tab')) out += ' ';
        else if (tag.startsWith('<w:br')) out += '\n';
        else {
            const text = m.at(1);
            if (text !== undefined) out += decodeEntities(text);
        }
    }
    return out;
}

/** Лимит распакованного word/document.xml: защита от zip-бомбы. */
export const MAX_DOCUMENT_XML_BYTES = 20 * 1024 * 1024;

/** В архиве нет word/document.xml: это zip, но не docx. */
export class DocxDocumentMissingError extends EssayFileUnreadableError {}

function readLimited(entry: JSZip.JSZipObject, maxBytes: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const stream = entry.nodeStream() as Readable;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
                stream.destroy();
                reject(new Error('word/document.xml is too large'));
                return;
            }
            chunks.push(chunk);
        });
        stream.on('end', () => {
            resolve(Buffer.concat(chunks).toString('utf8'));
        });
        stream.on('error', reject);
    });
}

/**
 * Извлекает текст из docx: абзацы w:p -> строки.
 * Бросает EssayFileUnreadableError (DocxDocumentMissingError, если нет word/document.xml).
 */
export async function extractDocxText(
    buffer: Buffer,
    maxXmlBytes = MAX_DOCUMENT_XML_BYTES,
): Promise<string> {
    let xml: string;
    try {
        const zip = await JSZip.loadAsync(buffer);
        const entry = zip.file('word/document.xml');
        if (!entry) throw new DocxDocumentMissingError();
        xml = await readLimited(entry, maxXmlBytes);
    } catch (error) {
        if (error instanceof DocxDocumentMissingError) throw error;
        throw new EssayFileUnreadableError();
    }
    const paragraphs: string[] = [];
    const re = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) paragraphs.push(paragraphText(m[1]));
    return paragraphs.join('\n');
}
