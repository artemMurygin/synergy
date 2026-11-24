import { extractText, getDocumentProxy } from 'unpdf';
import { EssayFileUnreadableError } from '../../domain/errors';

const MIN_AVG_CHARS_PER_PAGE = 20;

/** Текст PDF по страницам. Пустой/скан/защищённый/битый -> EssayFileUnreadableError. */
export async function extractPdfText(buffer: Buffer): Promise<string> {
    let pages: string[];
    try {
        const pdf = await getDocumentProxy(new Uint8Array(buffer));
        const result = await extractText(pdf, { mergePages: false });
        pages = result.text;
    } catch {
        // InvalidPDFException, PasswordException и прочие ошибки разбора
        throw new EssayFileUnreadableError();
    }
    const text = pages.join('\n').trim();
    const chars = pages.reduce((sum, p) => sum + p.trim().length, 0);
    if (!text || chars / Math.max(pages.length, 1) < MIN_AVG_CHARS_PER_PAGE) {
        throw new EssayFileUnreadableError();
    }
    return text;
}
