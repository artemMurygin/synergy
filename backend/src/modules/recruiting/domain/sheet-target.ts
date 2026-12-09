import { InvalidSheetTargetError } from './errors';

const COLUMN_PATTERN = /^[A-Z]{1,2}$/;

export interface SheetTargetInput {
    spreadsheetId: string;
    sheetId: number;
    sheetTitle: string;
    linkColumn: string;
    summaryColumn: string;
    createHeaders: boolean;
}

export class SheetTarget {
    private constructor(
        readonly spreadsheetId: string,
        readonly sheetId: number,
        readonly sheetTitle: string,
        readonly linkColumn: string,
        readonly summaryColumn: string,
        readonly createHeaders: boolean,
    ) {}

    static create(input: SheetTargetInput): SheetTarget {
        if (input.spreadsheetId.trim().length === 0) {
            throw new InvalidSheetTargetError('Идентификатор таблицы не может быть пустым');
        }
        for (const column of [input.linkColumn, input.summaryColumn]) {
            if (!COLUMN_PATTERN.test(column)) {
                throw new InvalidSheetTargetError(
                    `Колонка ${JSON.stringify(column)} должна быть буквами A..ZZ`,
                );
            }
        }
        if (input.linkColumn === input.summaryColumn) {
            throw new InvalidSheetTargetError('Колонки ссылки и саммари должны различаться');
        }
        return new SheetTarget(
            input.spreadsheetId,
            input.sheetId,
            input.sheetTitle,
            input.linkColumn,
            input.summaryColumn,
            input.createHeaders,
        );
    }
}
