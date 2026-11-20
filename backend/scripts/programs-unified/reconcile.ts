import { columnLetter } from './types';
import type { BatchProgram, SheetGrid } from './sheet-merge';

export interface Mismatch {
    readonly programId: string;
    readonly fieldId: string;
    /** A1-адрес ячейки в листе. */
    readonly cell: string;
    readonly expected: string;
    readonly actual: string;
}

export interface ReconcileReport {
    readonly mismatches: Mismatch[];
    readonly missingPrograms: string[];
    readonly expectedHyperlinks: number;
    readonly actualHyperlinks: number;
    /** 0 расхождений и числа гиперссылок совпали. */
    readonly ok: boolean;
}

const norm = (s: string): string => s.replace(/\r\n/g, '\n');

/** Сверка после записи (2.3): выгруженная таблица против JSON пачки по ячейкам плюс подсчёт гиперссылок в строках пачки. */
export function reconcile(
    grid: SheetGrid,
    programs: readonly BatchProgram[],
    options: {
        idFieldId: string;
        headerIdRow: number;
        /** Программы, пропущенные слиянием как уже существующие (`MergeResult.skippedExisting`): их значения не перезаписывались (D7). */
        skipProgramIds?: readonly string[];
    },
): ReconcileReport {
    const header = grid.rows[options.headerIdRow - 1] ?? [];
    const columns = new Map<string, number>();
    header.forEach((cell, i) => {
        if (cell.value !== '' && !columns.has(cell.value)) columns.set(cell.value, i);
    });
    const idColumn = columns.get(options.idFieldId);
    if (idColumn === undefined) throw new Error(`В строке ${options.headerIdRow} нет колонки ${options.idFieldId}`);

    const rowOf = new Map<string, number>();
    for (let r = options.headerIdRow; r < grid.rows.length; r++) {
        const id = grid.rows[r][idColumn]?.value;
        if (id && !rowOf.has(id)) rowOf.set(id, r);
    }

    const mismatches: Mismatch[] = [];
    const missingPrograms: string[] = [];
    let expectedHyperlinks = 0;
    let actualHyperlinks = 0;

    const skip = new Set(options.skipProgramIds ?? []);
    for (const program of programs) {
        if (skip.has(program.programId)) continue;
        const r = rowOf.get(program.programId);
        if (r === undefined) {
            missingPrograms.push(program.programId);
            continue;
        }
        for (const v of program.values) {
            const column = columns.get(v.fieldId);
            const cell = column === undefined ? undefined : grid.rows[r][column];
            const actual = cell?.value ?? '';
            if (v.hyperlink) {
                expectedHyperlinks++;
                if (cell?.hyperlink === v.hyperlink) actualHyperlinks++;
            }
            if (norm(actual) !== norm(v.value)) {
                mismatches.push({
                    programId: program.programId,
                    fieldId: v.fieldId,
                    cell: `${columnLetter(column ?? 0)}${r + 1}`,
                    expected: v.value,
                    actual,
                });
            }
        }
    }
    const ok = mismatches.length === 0 && missingPrograms.length === 0 && expectedHyperlinks === actualHyperlinks;
    return { mismatches, missingPrograms, expectedHyperlinks, actualHyperlinks, ok };
}
