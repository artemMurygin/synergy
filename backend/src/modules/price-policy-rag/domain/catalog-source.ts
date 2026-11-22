export interface SourceLink {
    readonly text: string;
    readonly url: string;
}

/** Ячейка источника: текст и ссылки (из гиперссылок, textFormatRuns и chipRuns). */
export interface SourceCell {
    readonly value: string;
    readonly links: readonly SourceLink[];
}

/** Сырой лист: строки ячеек без интерпретации. */
export interface SourceGrid {
    readonly rows: readonly (readonly SourceCell[])[];
}

/** Строка листа, разобранная по ID поля (строка 5 шапки) или по заголовкам. */
export interface SourceRecord {
    /** ПРГ-/КРС- ID, только для отчёта. Для строки без ID — пустая строка. */
    readonly sourceId: string;
    readonly cells: ReadonlyMap<string, SourceCell>;
    /** Подписи колонок (строка 4) по ID поля, для notes. */
    readonly labels: ReadonlyMap<string, string>;
}
