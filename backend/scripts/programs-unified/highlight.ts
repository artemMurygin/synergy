import type { SheetGrid } from './sheet-merge';
import { SUMMARY } from './summary-table';

/** Цвет фона в долях 0..1 (как `Color` Sheets API). */
export interface RgbColor {
    readonly red: number;
    readonly green: number;
    readonly blue: number;
}

/** Именованные цвета подкоманды `highlight`; `none` снимает заливку (белый фон). */
export const HIGHLIGHT_COLORS: Readonly<Record<string, RgbColor>> = {
    yellow: { red: 1, green: 0.949, blue: 0.8 },
    none: { red: 1, green: 1, blue: 1 },
};

/** Заливка строк листа; значения ячеек не меняются. */
export interface RowHighlightGateway {
    readGrid(sheet: string): Promise<SheetGrid>;
    /** Фон строк целиком (1-based номера строк), только `userEnteredFormat.backgroundColor`. */
    highlightRows(sheet: string, rows: readonly number[], color: RgbColor): Promise<void>;
}

export interface HighlightReport {
    readonly dryRun: boolean;
    readonly color: string;
    readonly rows: { programId: string; row: number }[];
    readonly notFound: string[];
}

/**
 * Заливка строк программ листа «Программы (новая шапка)» по ID в колонке A. Не найден хоть один ID или ID
 * встречается дважды — ничего не пишется.
 */
export async function highlightCommand(
    gateway: RowHighlightGateway,
    args: { programs: readonly string[]; color: string; dryRun: boolean },
): Promise<HighlightReport> {
    const color = HIGHLIGHT_COLORS[args.color];
    if (!color) throw new Error(`--color: ${Object.keys(HIGHLIGHT_COLORS).join(' | ')}`);
    if (args.programs.length === 0) throw new Error('--programs: хотя бы один ID программы');
    const grid = await gateway.readGrid(SUMMARY.programsSheet);
    const rowsOf = new Map<string, number[]>();
    for (let r = SUMMARY.firstDataRow - 1; r < grid.rows.length; r++) {
        const id = grid.rows[r][0]?.value.trim();
        if (id) rowsOf.set(id, [...(rowsOf.get(id) ?? []), r + 1]);
    }
    const rows: HighlightReport['rows'] = [];
    const notFound: string[] = [];
    for (const programId of args.programs) {
        const found = rowsOf.get(programId) ?? [];
        if (found.length > 1) throw new Error(`ID ${programId} встречается в листе программ дважды (строки ${found.join(', ')}): заливка остановлена`);
        if (found.length === 0) notFound.push(programId);
        else rows.push({ programId, row: found[0] });
    }
    if (notFound.length > 0) throw new Error(`Не найдены в листе программ: ${notFound.join(', ')}`);
    if (!args.dryRun) await gateway.highlightRows(SUMMARY.programsSheet, rows.map((r) => r.row), color);
    return { dryRun: args.dryRun, color: args.color, rows, notFound };
}
