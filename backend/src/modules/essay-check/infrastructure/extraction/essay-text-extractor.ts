import { fileTypeFromBuffer } from 'file-type';
import { EssayFileUnreadableError, EssayFileUnsupportedError } from '../../domain/errors';
import type { EssayTextExtractor } from '../../domain/ports/essay-text-extractor.port';
import { DocxDocumentMissingError, extractDocxText } from './docx-text';
import { extractPdfText } from './pdf-text';

/** Имя потока, который есть только у docx, защищённого паролем (в каталоге CFB хранится как UTF-16LE). */
const ENCRYPTED_PACKAGE = Buffer.from('EncryptedPackage', 'utf16le');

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
            try {
                return { text: await extractDocxText(input.buffer), source: 'docx' };
            } catch (error) {
                if (error instanceof DocxDocumentMissingError)
                    throw new EssayFileUnsupportedError();
                throw error;
            }
        }
        // docx с паролем лежит в CFB-контейнере (как и старый .doc, который не поддерживается).
        if (type?.ext === 'cfb' && input.buffer.includes(ENCRYPTED_PACKAGE)) {
            throw new EssayFileUnreadableError();
        }
        throw new EssayFileUnsupportedError();
    }
}
