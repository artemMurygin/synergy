/** Итог точечной правки файла для агента. */
export interface EditOutcome {
    /** Сколько операций применено. */
    applied: number;
    /** Сколько вхождений заменили операции `replace_text`. */
    replacements: number;
    /** Что агенту стоит знать: смешанное оформление, пропущенные абзацы. */
    warnings: string[];
}
