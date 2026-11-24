import type { DocBlock } from '../doc-block';

export interface DocReadResult {
    blocks: DocBlock[];
    /** Сколько рисунков во всём документе пропущено (они только отмечаются). */
    skippedImages: number;
    /** Индекс блока, с которого продолжить чтение, если ответ усечён лимитом. */
    nextOffset?: number;
}

/** Работа с docx: чтение в блоки (рисунки только отмечаются) и создание из блоков. */
export abstract class WordDocumentPort {
    /** `offset` — индекс первого блока, `maxChars` — мягкий лимит текста в ответе. */
    abstract read(document: Buffer, offset?: number, maxChars?: number): Promise<DocReadResult>;
    abstract create(blocks: readonly DocBlock[]): Promise<Buffer>;
}
