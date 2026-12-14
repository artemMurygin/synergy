import type { RemoteFileId } from '../google/remote-file-id';
import type { TextReplacement } from '../google/text-replacement';

/** Google Docs: точечные замены и чтение текста. */
export abstract class GoogleDocsPort {
    abstract replaceAll(input: {
        id: RemoteFileId;
        replacements: TextReplacement[];
    }): Promise<{ occurrences: number }>;
    /** Текст документа (экспорт markdown) с лимитом длины. */
    abstract readText(input: {
        id: RemoteFileId;
        offset: number;
        limit: number;
    }): Promise<{ text: string; nextOffset?: number }>;
}
