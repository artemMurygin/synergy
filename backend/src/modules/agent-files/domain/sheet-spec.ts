import { CellValue, type CellInput } from './cell-value';
import { WorkspaceError, WorkspaceErrorCode } from './errors';

export const MAX_SHEET_NAME_LENGTH = 31;
export const MAX_SHEET_ROWS = 1000;
export const MAX_SHEET_COLUMNS = 50;
const MAX_COLUMN_WIDTH = 255;
const FORBIDDEN_SHEET_NAME_CHARS = /[[\]:*?/\\]/;

export interface SheetSpecInput {
    name: string;
    header: readonly string[];
    rows: readonly (readonly CellInput[])[];
    columnWidths?: readonly number[];
    freezeHeader?: boolean;
}

/** Лист xlsx для создания: имя ≤ 31, число строк и столбцов за вызов ограничено. */
export class SheetSpec {
    private constructor(
        readonly name: string,
        readonly header: readonly string[],
        readonly rows: readonly (readonly CellValue[])[],
        readonly columnWidths: readonly number[] | undefined,
        readonly freezeHeader: boolean,
    ) {
        Object.freeze(this);
    }

    static of(input: SheetSpecInput): SheetSpec {
        const name = input.name.trim();
        if (name.length === 0 || name.length > MAX_SHEET_NAME_LENGTH) {
            invalid(`Имя листа: от 1 до ${String(MAX_SHEET_NAME_LENGTH)} символов`);
        }
        if (FORBIDDEN_SHEET_NAME_CHARS.test(name) || name.startsWith("'") || name.endsWith("'")) {
            invalid('Имя листа содержит недопустимые символы');
        }
        if (input.header.length === 0 || input.header.length > MAX_SHEET_COLUMNS) {
            invalid(`Заголовок: от 1 до ${String(MAX_SHEET_COLUMNS)} столбцов`);
        }
        if (input.rows.length > MAX_SHEET_ROWS) {
            invalid(`За один вызов не больше ${String(MAX_SHEET_ROWS)} строк`);
        }
        const rows = input.rows.map((row) => {
            if (row.length > MAX_SHEET_COLUMNS) {
                invalid(`В строке не больше ${String(MAX_SHEET_COLUMNS)} столбцов`);
            }
            return Object.freeze(row.map((cell) => CellValue.from(cell)));
        });
        const widths = input.columnWidths;
        if (widths !== undefined) {
            if (widths.length > input.header.length) invalid('Ширин столбцов больше, чем столбцов');
            if (widths.some((w) => !Number.isFinite(w) || w <= 0 || w > MAX_COLUMN_WIDTH)) {
                invalid(`Ширина столбца: от 0 до ${String(MAX_COLUMN_WIDTH)}`);
            }
        }
        return new SheetSpec(
            name,
            Object.freeze([...input.header]),
            Object.freeze(rows),
            widths === undefined ? undefined : Object.freeze([...widths]),
            input.freezeHeader ?? true,
        );
    }
}

function invalid(message: string): never {
    throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, message);
}
