import { fileTypeFromBuffer } from 'file-type';
import JSZip from 'jszip';
import { EssayFileUnreadableError, EssayFileUnsupportedError } from '../../domain/errors';
import type { EssayTextExtractor } from '../../domain/ports/essay-text-extractor.port';
import { extractDocxText } from './docx-text';
import { extractPdfText } from './pdf-text';

/** Тип определяется по сигнатуре содержимого, имя файла не учитывается. */
export class ZipPdfEssayTextExtractor implements EssayTextExtractor {
    async extract(input: {
        buffer: Buffer;
        fileName: string;
    }): Promise<{ text: string; source: 'docx' | 'pdf' }> {
        const type = await fileTypeFromBuffer(input.buffer);
        if (type?.ext === 'pdf') {
            return { text: await extractPdfText(input.buffer), source: 'pdf' };
        }
        if (type?.ext === 'docx' || type?.ext === 'zip') {
            await this.assertWordDocument(input.buffer);
            return { text: await extractDocxText(input.buffer), source: 'docx' };
        }
        throw new EssayFileUnsupportedError();
    }

    private async assertWordDocument(buffer: Buffer): Promise<void> {
        let zip: JSZip;
        try {
            zip = await JSZip.loadAsync(buffer);
        } catch {
            throw new EssayFileUnreadableError();
        }
        if (!zip.file('word/document.xml')) throw new EssayFileUnsupportedError();
    }
}
