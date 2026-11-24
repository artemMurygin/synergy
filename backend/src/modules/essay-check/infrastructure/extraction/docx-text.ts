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
        if (ent[0] === '#') {
            const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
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
    const token = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:tab\s*\/>|<w:br\s*\/>|<w:br\s[^>]*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = token.exec(paragraph)) !== null) {
        const tag = m[0];
        if (tag.startsWith('<w:tab')) out += ' ';
        else if (tag.startsWith('<w:br')) out += '\n';
        else if (m[1] !== undefined) out += decodeEntities(m[1]);
    }
    return out;
}

/** Извлекает текст из docx: абзацы w:p -> строки. Бросает EssayFileUnreadableError. */
export async function extractDocxText(buffer: Buffer): Promise<string> {
    let xml: string;
    try {
        const zip = await JSZip.loadAsync(buffer);
        const entry = zip.file('word/document.xml');
        if (!entry) throw new Error('word/document.xml not found');
        xml = await entry.async('string');
    } catch {
        throw new EssayFileUnreadableError();
    }
    const paragraphs: string[] = [];
    const re = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) paragraphs.push(paragraphText(m[1]));
    return paragraphs.join('\n');
}
