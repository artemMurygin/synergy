/** Значение ячейки xlsx при чтении. */
export type CellValue =
    | { kind: 'empty' }
    | { kind: 'text'; value: string }
    | { kind: 'number'; value: number }
    | { kind: 'boolean'; value: boolean }
    /** Дата или дата-время Excel; значение — ISO 8601 (`2026-11-23` или `2026-11-23T10:30:00.000Z`). */
    | { kind: 'date'; value: string }
    | { kind: 'formula'; formula: string };
