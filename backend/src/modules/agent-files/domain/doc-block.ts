import { WorkspaceError, WorkspaceErrorCode } from './errors';

export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 20;
const MAX_LIST_ITEMS = 200;

export interface TextRun {
    text: string;
    bold: boolean;
    italic: boolean;
}

export type DocBlock =
    | { type: 'heading'; level: 1 | 2 | 3; text: string }
    | { type: 'paragraph'; runs: TextRun[] }
    | { type: 'list'; ordered: boolean; items: string[] }
    | { type: 'table'; header: string[]; rows: string[][] };

export interface ReadListItem {
    text: string;
    /** Номер абзаца (с 1, по порядку `w:p` верхнего уровня); у абзацев в `w:sdt` номера нет. */
    paragraph?: number;
    editable: boolean;
}

/**
 * Блок при чтении docx, пригодный для точечной правки: номера абзацев и таблиц считаются с 1,
 * строки и столбцы таблицы тоже с 1 (первая строка — заголовок).
 */
export type ReadBlock =
    | { type: 'heading'; level: 1 | 2 | 3; text: string; paragraph?: number; editable: boolean }
    | { type: 'paragraph'; runs: TextRun[]; paragraph?: number; editable: boolean }
    | { type: 'list'; ordered: boolean; items: ReadListItem[] }
    | {
          type: 'table';
          /** Номер таблицы по порядку `w:tbl`; у таблицы в `w:sdt` номера нет. */
          table?: number;
          header: string[];
          rows: string[][];
          /** Номера столбцов ячеек по строкам (с учётом `gridSpan`); есть только при объединённых ячейках. */
          columns?: number[][];
          /** Ячейки с полями, ревизиями или элементами управления: их править нельзя. */
          lockedCells?: { row: number; column: number }[];
          editable: boolean;
      };

export type DocBlockInput =
    | { type: 'heading'; level: number; text: string }
    | { type: 'paragraph'; runs: readonly { text: string; bold?: boolean; italic?: boolean }[] }
    | { type: 'list'; ordered?: boolean; items: readonly string[] }
    | { type: 'table'; header: readonly string[]; rows: readonly (readonly string[])[] };

/** Блок docx: заголовок 1–3, абзац из непустых runs, список, таблица с лимитами размера. */
export const DocBlock = {
    of(input: DocBlockInput): DocBlock {
        switch (input.type) {
            case 'heading': {
                const { level } = input;
                if (level !== 1 && level !== 2 && level !== 3)
                    invalid('Уровень заголовка: 1, 2 или 3');
                return { type: 'heading', level, text: nonEmpty(input.text, 'Заголовок') };
            }
            case 'paragraph': {
                if (input.runs.length === 0)
                    invalid('Абзац должен содержать хотя бы один фрагмент');
                return {
                    type: 'paragraph',
                    runs: input.runs.map((run) => ({
                        text: nonEmpty(run.text, 'Фрагмент текста'),
                        bold: run.bold ?? false,
                        italic: run.italic ?? false,
                    })),
                };
            }
            case 'list': {
                if (input.items.length === 0 || input.items.length > MAX_LIST_ITEMS) {
                    invalid(`Список: от 1 до ${String(MAX_LIST_ITEMS)} пунктов`);
                }
                return {
                    type: 'list',
                    ordered: input.ordered ?? false,
                    items: input.items.map((item) => nonEmpty(item, 'Пункт списка')),
                };
            }
            case 'table': {
                const columns = input.header.length;
                if (columns === 0 || columns > MAX_TABLE_COLUMNS) {
                    invalid(`Таблица: от 1 до ${String(MAX_TABLE_COLUMNS)} столбцов`);
                }
                if (input.rows.length > MAX_TABLE_ROWS)
                    invalid(`Таблица: не больше ${String(MAX_TABLE_ROWS)} строк`);
                if (input.rows.some((row) => row.length !== columns)) {
                    invalid(
                        'Длина каждой строки таблицы должна совпадать с числом столбцов заголовка',
                    );
                }
                return {
                    type: 'table',
                    header: [...input.header],
                    rows: input.rows.map((row) => [...row]),
                };
            }
            default:
                return invalid('Неизвестный тип блока документа');
        }
    },
};

function nonEmpty(text: string, what: string): string {
    if (text.trim().length === 0) invalid(`${what} не может быть пустым`);
    return text;
}

function invalid(message: string): never {
    throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, message);
}
