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
