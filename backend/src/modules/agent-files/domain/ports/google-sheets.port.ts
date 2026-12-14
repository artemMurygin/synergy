import type { RemoteFileId } from '../google/remote-file-id';
import type { SpreadsheetOperation } from '../google/spreadsheet-operations';

/** Значения одного листа (форматированные) для проверки формул. */
export interface SheetValues {
    sheet: string;
    /** Идентификатор листа (gid) для экспорта. */
    sheetId: number;
    rows: string[][];
}

/** Google Sheets: типизированные операции и чтение. */
export abstract class GoogleSheetsPort {
    /** Один `batchUpdate` + `values.batchUpdate`. */
    abstract apply(input: { id: RemoteFileId; operations: SpreadsheetOperation[] }): Promise<void>;
    abstract readRange(input: {
        id: RemoteFileId;
        range: string;
    }): Promise<{ rows: string[][]; nextRange?: string }>;
    /** Все значения всех листов. */
    abstract readAllValues(id: RemoteFileId): Promise<SheetValues[]>;
}
