/** Лист книги: `rows[r - 1][c]`, колонка A = индекс 0. Значения ячеек уже приведены к тексту. */
export interface SheetData {
    readonly name: string;
    /** Скрытый лист (метаданные книги): в манифест не попадает (D11). */
    readonly hidden: boolean;
    readonly rows: readonly (readonly string[])[];
}

export interface BookData {
    /** Короткое имя книги в ссылках происхождения (`ЦП`). */
    readonly id: string;
    readonly sheets: readonly SheetData[];
}

/** Ссылка на ячейку/строку: `книга!лист!ячейка`, имя листа как в Google. */
export function cellRef(book: string, sheet: string, cell: string): string {
    return `${book}!${sheet}!${cell}`;
}

export function columnLetter(index: number): string {
    let n = index + 1;
    let result = '';
    while (n > 0) {
        const rest = (n - 1) % 26;
        result = String.fromCharCode(65 + rest) + result;
        n = Math.floor((n - 1) / 26);
    }
    return result;
}

export function columnIndex(letter: string): number {
    let n = 0;
    for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}
