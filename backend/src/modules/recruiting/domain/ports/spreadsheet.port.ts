import { type SheetLink } from '../sheet-link';
import { type SheetTarget } from '../sheet-target';

export interface SheetDescription {
    spreadsheetId: string;
    sheetId: number;
    sheetTitle: string;
    headerRow: string[];
}

export interface SheetRow {
    link: string;
    summary: string;
}

export abstract class SpreadsheetPort {
    /** @throws SheetAccessDeniedError, SheetNotFoundError */
    abstract describeSheet(link: SheetLink): Promise<SheetDescription>;
    /** Значения колонки ссылок для дедупа. */
    abstract readColumn(target: SheetTarget, column: string): Promise<string[]>;
    /** Записывает заголовки «Ссылка» и «Саммари» в строку 1. */
    abstract writeHeaders(target: SheetTarget): Promise<void>;
    /** `values.append`, `INSERT_ROWS`, `RAW`; существующие строки не меняются. */
    abstract appendRows(target: SheetTarget, rows: SheetRow[]): Promise<void>;
    abstract serviceAccountEmail(): string | null;
}
