import type { DocBlock, ReadBlock } from '../doc-block';
import type { DocxEditOperation } from '../docx-edit-operation';
import type { EditOutcome } from '../edit-outcome';

export interface DocReadResult {
    blocks: ReadBlock[];
    /** Сколько рисунков во всём документе пропущено (они только отмечаются). */
    skippedImages: number;
    /** Индекс блока, с которого продолжить чтение, если ответ усечён лимитом. */
    nextOffset?: number;
}

/** Работа с docx: чтение в блоки (рисунки только отмечаются), создание из блоков и точечная правка. */
export abstract class WordDocumentPort {
    /** `offset` — индекс первого блока, `maxChars` — мягкий лимит текста в ответе. */
    abstract read(document: Buffer, offset?: number, maxChars?: number): Promise<DocReadResult>;
    abstract create(blocks: readonly DocBlock[]): Promise<Buffer>;
    /**
     * Применяет операции к копии файла атомарно: при неприменимой операции — `EditOperationError`
     * с её номером, исходный буфер не меняется. Номера абзацев и таблиц — как при чтении.
     */
    abstract edit(input: {
        file: Buffer;
        operations: readonly DocxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }>;
}
