import type { CellValue } from '../cell-value';
import type { CellValue as RecalculatedCell } from '../verification/deterministic-checks';

export interface SheetInfo {
    name: string;
    rows: number;
    columns: number;
    hidden: boolean;
}

export interface WorkbookInfo {
    sheets: SheetInfo[];
}

export interface ReadRangeResult {
    rows: CellValue[][];
    /** Диапазон для продолжения, если ответ усечён лимитом. */
    nextRange?: string;
}

/** Работа с xlsx: читаем значения, не оформление.  */
export abstract class SpreadsheetPort {
    abstract inspect(workbook: Buffer): Promise<WorkbookInfo>;
    abstract read(
        workbook: Buffer,
        sheet: string,
        range?: string,
        maxCells?: number,
    ): Promise<ReadRangeResult>;
    /** Значения всех ячеек книги: ошибки формул приходят текстом (`#DIV/0!`). Для детерминированных проверок. */
    abstract cellValues(workbook: Buffer): Promise<RecalculatedCell[]>;
}
