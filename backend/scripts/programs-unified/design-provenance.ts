import type { DesignMatch, DesignProgram } from './design-match';
import type { FieldInfo } from './summary-table';
import { sameSheet } from './sheet-names';
import { cellRef, columnIndex, columnLetter } from './types';
import { normalizeText, validateValues, type ExtractMethod } from './value-validator';

export type ProvenanceStatus = 'подтверждено' | 'расходится' | 'не найдено';

export interface ProvenanceEntry {
    readonly programId: string;
    readonly fieldId: string;
    readonly value: string;
    readonly status: ProvenanceStatus;
    readonly source: string;
    readonly method: ExtractMethod | '';
    readonly note: string;
}

export const NOT_FOUND_NOTE = 'источник не найден';
export const DIVERGES_SOURCE_NOTE = 'расходится с источником';
const OTHER_COLUMN_NOTE = 'другая колонка, чем у остальных программ листа';
const HEADER_NOTE = 'из шапки колонки';
const EMPTY_NOTE = 'ячейка колонки пуста: «-» = предложения нет';
/** «-» (и тире) в таблице эксперта — «нет предложения». */
const DASH = /^\s*[-–—]\s*$/;

/** Поля, у которых происхождение не ищется: МБ и коды сделаны в группе 4, ID и служебные — не из источников. */
export function provenanceExcluded(fieldId: string): boolean {
    return (
        fieldId.startsWith('content.') ||
        fieldId.startsWith('service.') ||
        ['program.academic_degree', 'program.direction_code', 'program.id', 'program.seq_no'].includes(fieldId)
    );
}

/** Короткие значения («Да», «-», «+») встречаются в строке много раз: им засчитывается только колонка листа. */
const isAmbiguous = (value: string): boolean => value.trim().length <= 2;

interface Candidate {
    readonly column: number;
    readonly ref: string;
    readonly text: string;
    readonly header: boolean;
}

export interface DesignProvenanceInput {
    readonly bookId: string;
    readonly designs: readonly DesignProgram[];
    readonly matches: readonly DesignMatch[];
    readonly fields: readonly FieldInfo[];
    /** Сырые ячейки строки прайса (A = 0). */
    readonly rowCells: (sheet: string, row: number) => readonly string[];
    /** Заголовок факультета/блока над строкой (источник для `протянуто`). */
    readonly facultyHeader?: (sheet: string, row: number) => { ref: string; text: string } | undefined;
    /** Ячейки шапки листа в колонке (значение вида «Очная 4 г» стоит в шапке, а не в строке). */
    readonly columnHeader?: (sheet: string, column: number) => readonly { ref: string; text: string }[];
}

const truncate = (text: string, max = 120): string => {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

/**
 * Происхождение значений 50 программ дизайна (пачка 0, D8): каждое заполненное значение ищется валидатором
 * в ячейках сопоставленной строки прайса (и в заголовке факультета). Колонка поля выбирается по большинству
 * программ того же листа: если в ней значения нет, но ячейка заполнена — `расходится с источником`; если
 * значение нашлось только в другой ячейке — подтверждено с пометкой; иначе — `источник не найден`.
 */
export function designProvenance(input: DesignProvenanceInput): ProvenanceEntry[] {
    const kinds = new Map(input.fields.map((f) => [f.id, f.kind]));
    const fieldIds = input.fields.map((f) => f.id).filter((id) => !provenanceExcluded(id));
    const matchOf = new Map(input.matches.map((m) => [m.programId, m]));

    const candidatesOf = (design: DesignProgram, fieldId: string, match: DesignMatch): Candidate[] => {
        const value = design.values[fieldId] ?? '';
        const cells: Candidate[] = input.rowCells(match.sheet, match.row).map((text, column) => ({
            column,
            ref: cellRef(input.bookId, match.sheet, `${columnLetter(column)}${match.row}`),
            text,
            header: false,
        }));
        const header = input.facultyHeader?.(match.sheet, match.row);
        if (header) cells.push({ column: -1, ref: header.ref, text: header.text, header: true });
        const filled = cells.filter((c) => c.text.trim() !== '');
        const result = validateValues(
            filled.map((c) => ({
                programId: design.programId,
                field: fieldId,
                kind: kinds.get(fieldId) ?? 'text',
                value,
                source: c.ref,
                method: c.header ? 'протянуто' : 'скопировано',
            })),
            { cellText: (ref) => filled.find((c) => c.ref === ref)?.text, headerRefs: new Set(header ? [header.ref] : []) },
        );
        const ok = new Set(result.passed.map((p) => p.item.source));
        // короткое значение («Да») подстрокой найдётся в любом слове («Дизайн»): только ячейка целиком
        const exact = (c: Candidate): boolean => !isAmbiguous(value) || normalizeText(c.text) === normalizeText(value);
        return filled.filter((c) => ok.has(c.ref) && exact(c));
    };

    // колонка поля по большинству программ листа
    const consensus = new Map<string, number>();
    const votesOf = new Map<string, number>();
    for (const fieldId of fieldIds) {
        const votes = new Map<string, Map<number, number>>();
        for (const design of input.designs) {
            const match = matchOf.get(design.programId);
            if (!match || (design.values[fieldId] ?? '').trim() === '') continue;
            const sheetVotes = votes.get(match.sheet) ?? new Map<number, number>();
            for (const c of candidatesOf(design, fieldId, match)) sheetVotes.set(c.column, (sheetVotes.get(c.column) ?? 0) + 1);
            votes.set(match.sheet, sheetVotes);
        }
        for (const [sheet, sheetVotes] of votes) {
            const best = [...sheetVotes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
            if (best) {
                consensus.set(`${sheet}\u0000${fieldId}`, best[0]);
                votesOf.set(`${sheet}\u0000${fieldId}`, best[1]);
            }
        }
    }

    // колонка из словаря («Источник в первоисточниках»: «ЦП: СПО!H, БАК/СПЦ!J») — когда большинства нет
    const sourceColumns = new Map(input.fields.map((f) => [f.id, dictionaryColumns(f.source)]));
    const columnOf = (sheet: string, fieldId: string): number | undefined =>
        consensus.get(`${sheet}\u0000${fieldId}`) ?? sourceColumns.get(fieldId)?.find((c) => sameSheet(c.sheet, sheet))?.column;

    const entries: ProvenanceEntry[] = [];
    for (const design of input.designs) {
        const match = matchOf.get(design.programId);
        for (const fieldId of fieldIds) {
            const value = design.values[fieldId] ?? '';
            if (value.trim() === '') continue;
            const base = { programId: design.programId, fieldId, value };
            if (!match) {
                entries.push({ ...base, status: 'не найдено', source: '', method: '', note: `${NOT_FOUND_NOTE}: строка прайса не сопоставлена` });
                continue;
            }
            const candidates = candidatesOf(design, fieldId, match);
            const column = columnOf(match.sheet, fieldId);
            const inColumn = candidates.find((c) => c.column === column);
            const other = isAmbiguous(value) ? undefined : (candidates.find((c) => !c.header) ?? candidates[0]);
            const chosen = inColumn ?? other;
            if (chosen) {
                const method: ExtractMethod = chosen.header ? 'протянуто' : normalizeText(chosen.text) === normalizeText(value) ? 'скопировано' : 'разобрано';
                entries.push({ ...base, status: 'подтверждено', source: chosen.ref, method, note: inColumn ? '' : OTHER_COLUMN_NOTE });
                continue;
            }
            const known = column !== undefined && column >= 0;
            const header = known ? input.columnHeader?.(match.sheet, column).find((h) => normalizeText(h.text).includes(normalizeText(value))) : undefined;
            if (header && !isAmbiguous(value)) {
                entries.push({ ...base, status: 'подтверждено', source: header.ref, method: 'протянуто', note: HEADER_NOTE });
                continue;
            }
            const cells = input.rowCells(match.sheet, match.row);
            const expected = known ? (cells[column] ?? '') : '';
            if (known && DASH.test(value) && expected.trim() === '') {
                const ref = cellRef(input.bookId, match.sheet, `${columnLetter(column)}${match.row}`);
                entries.push({ ...base, status: 'подтверждено', source: ref, method: 'выведено', note: EMPTY_NOTE });
                continue;
            }
            // «-» против заполненной ячейки колонки, выбранной одной программой, — скорее общая ячейка (цена + срок), чем расхождение
            const weak = DASH.test(value) && (votesOf.get(`${match.sheet}\u0000${fieldId}`) ?? 0) < 2;
            if (expected.trim() !== '' && !weak) {
                entries.push({
                    ...base,
                    status: 'расходится',
                    source: cellRef(input.bookId, match.sheet, `${columnLetter(column!)}${match.row}`),
                    method: '',
                    note: `${DIVERGES_SOURCE_NOTE}: в ячейке «${truncate(expected)}»`,
                });
                continue;
            }
            entries.push({ ...base, status: 'не найдено', source: '', method: '', note: NOT_FOUND_NOTE });
        }
    }
    return entries;
}

/** Колонки листов из текста источника словаря: «ЦП: СПО!H, МБ БАК!K» -> [{СПО, H}, {МБ БАК, K}]. */
export function dictionaryColumns(source: string): { sheet: string; column: number }[] {
    const result: { sheet: string; column: number }[] = [];
    for (const part of source.split(/[,;]/)) {
        const match = /(?:^|:)\s*([^:!]+?)\s*!\s*([A-Z]{1,2})(?![A-Za-z])/.exec(part.trim());
        if (match) result.push({ sheet: match[1].trim(), column: columnIndex(match[2]) });
    }
    return result;
}

/** Строка листа «Происхождение»: ID программы, ID поля, Значение, Источник, Способ, Примечание, Пачка. */
export function provenanceOriginRow(entry: ProvenanceEntry, batch: string): string[] {
    return [entry.programId, entry.fieldId, entry.value, entry.source, entry.method, entry.note, batch];
}

export interface ProvenanceSummary {
    readonly confirmed: number;
    readonly diverges: number;
    readonly notFound: number;
    readonly byField: Record<string, Record<ProvenanceStatus, number>>;
}

export function summarizeProvenance(entries: readonly ProvenanceEntry[]): ProvenanceSummary {
    const byField: Record<string, Record<ProvenanceStatus, number>> = {};
    for (const e of entries) {
        byField[e.fieldId] ??= { подтверждено: 0, расходится: 0, 'не найдено': 0 };
        byField[e.fieldId][e.status]++;
    }
    return {
        confirmed: entries.filter((e) => e.status === 'подтверждено').length,
        diverges: entries.filter((e) => e.status === 'расходится').length,
        notFound: entries.filter((e) => e.status === 'не найдено').length,
        byField,
    };
}
