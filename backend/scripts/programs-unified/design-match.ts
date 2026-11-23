import { normalizeName, similarity, titleSimilarity } from '../../src/modules/sheets-qa/infrastructure/name-matching';
import type { ManifestProgram } from './manifest';
import type { SheetGrid } from './sheet-merge';
import { sameSheet } from './sheet-names';
import { headerColumns, SUMMARY } from './summary-table';

/** Программа дизайна (строка сводной таблицы) с ключом сопоставления с прайсом. */
export interface DesignProgram {
    readonly programId: string;
    /** Строка листа программ (1-based). */
    readonly row: number;
    readonly org: string;
    readonly level: string;
    readonly name: string;
    readonly code: string;
    /** Значения строки по ID полей. */
    readonly values: Readonly<Record<string, string>>;
}

/**
 * Где программы дизайна стоят в прайсах ЦП (сверено вручную по оригиналу на 20.11). Сопоставление ищет
 * строку только в этих диапазонах: в других местах листа встречаются одноимённые программы других факультетов.
 */
export const DESIGN_PRICE_ROWS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
    СПО: [[29, 33]],
    'БАК/СПЦ': [[115, 136]],
    МАГ: [[64, 70]],
    'АСП/ОРД': [[33, 37]],
    МТИ: [
        [18, 18],
        [36, 37],
    ],
    МАП: [
        [21, 23],
        [60, 64],
    ],
};

/** Лист прайса ЦП по вузу и уровню программы дизайна. */
export function designSheetOf(org: string, level: string): string | undefined {
    const o = org.trim().toLowerCase();
    if (o === 'мти') return 'МТИ';
    if (o === 'мап') return 'МАП';
    const l = level.trim().toLowerCase();
    if (l === 'колледж' || l === 'спо') return 'СПО';
    if (l === 'бак' || l === 'спц') return 'БАК/СПЦ';
    if (l === 'маг') return 'МАГ';
    if (l === 'асп' || l === 'орд') return 'АСП/ОРД';
    return undefined;
}

/** Программы дизайна из листа программ: строки с `ПРГ-NNNN` и пачкой `design-expert` (или без пачки). */
export function designProgramsOf(grid: SheetGrid, batchFieldId = 'service.batch', designBatch = 'design-expert'): DesignProgram[] {
    const columns = headerColumns(grid);
    const result: DesignProgram[] = [];
    for (let r = SUMMARY.firstDataRow - 1; r < grid.rows.length; r++) {
        const row = grid.rows[r];
        const values: Record<string, string> = {};
        for (const c of columns) values[c.id] = row[c.index]?.value ?? '';
        const id = values[SUMMARY.idFieldId]?.trim() ?? '';
        if (!/^ПРГ-\d+$/.test(id)) continue;
        const batch = values[batchFieldId]?.trim() ?? '';
        if (batch !== '' && batch !== designBatch) continue;
        const name = ['program.specialty', 'program.direction', 'program.profile', 'program.qualification']
            .map((f) => (values[f] ?? '').replace(/\s+/g, ' ').trim())
            .filter(Boolean)
            .join(' ');
        result.push({
            programId: id,
            row: r + 1,
            org: values['org.name'] ?? '',
            level: values['program.level'] ?? '',
            name,
            code: (values['program.direction_code'] ?? '').trim(),
            values,
        });
    }
    return result;
}

export interface DesignMatch {
    readonly programId: string;
    readonly manifestId: string;
    readonly sheet: string;
    readonly row: number;
    readonly score: number;
}

export interface DesignMatchResult {
    readonly matches: DesignMatch[];
    /** Программы дизайна без строки прайса (с причиной). */
    readonly unmatched: { programId: string; reason: string }[];
}

const MIN_SCORE = 0.5;
const CODE_BONUS = 0.5;

function inRanges(row: number, ranges: readonly (readonly [number, number])[]): boolean {
    return ranges.some(([from, to]) => row >= from && row <= to);
}

/**
 * Сопоставление программ дизайна со строками манифеста прайса (один к одному): сходство названий
 * (`titleSimilarity`, как связь «прайс -> МБ») плюс бонус за код направления в строке; при равенстве —
 * точнее по биграммам, затем ближе по порядку в диапазоне. Ищется только в `DESIGN_PRICE_ROWS`.
 */
export function matchDesignPrograms(
    designs: readonly DesignProgram[],
    manifest: readonly ManifestProgram[],
    rowCells: (sheet: string, row: number) => readonly string[],
    ranges: Readonly<Record<string, readonly (readonly [number, number])[]>> = DESIGN_PRICE_ROWS,
): DesignMatchResult {
    const matches: DesignMatch[] = [];
    const unmatched: DesignMatchResult['unmatched'] = [];
    const bySheet = new Map<string, DesignProgram[]>();
    for (const design of designs) {
        const sheet = designSheetOf(design.org, design.level);
        if (sheet === undefined) {
            unmatched.push({ programId: design.programId, reason: `нет листа прайса для «${design.org} / ${design.level}»` });
            continue;
        }
        bySheet.set(sheet, [...(bySheet.get(sheet) ?? []), design]);
    }
    for (const [sheet, group] of bySheet) {
        const sheetRanges = Object.entries(ranges).find(([name]) => sameSheet(name, sheet))?.[1] ?? [];
        const candidates = manifest.filter((p) => sameSheet(p.sheet, sheet) && inRanges(p.row, sheetRanges));
        const pairs: { d: number; c: number; score: number; dice: number; order: number }[] = [];
        group.forEach((design, d) => {
            candidates.forEach((candidate, c) => {
                const cells = rowCells(candidate.sheet, candidate.row);
                const code = design.code !== '' && cells.some((cell) => cell.includes(design.code));
                const score = titleSimilarity(design.name, candidate.title) + (code ? CODE_BONUS : 0);
                if (score < MIN_SCORE) return;
                pairs.push({ d, c, score, dice: similarity(normalizeName(design.name), normalizeName(candidate.title)), order: Math.abs(d - c) });
            });
        });
        pairs.sort((a, b) => b.score - a.score || b.dice - a.dice || a.order - b.order);
        const usedD = new Set<number>();
        const usedC = new Set<number>();
        for (const pair of pairs) {
            if (usedD.has(pair.d) || usedC.has(pair.c)) continue;
            usedD.add(pair.d);
            usedC.add(pair.c);
            const candidate = candidates[pair.c];
            matches.push({ programId: group[pair.d].programId, manifestId: candidate.id, sheet: candidate.sheet, row: candidate.row, score: Number(pair.score.toFixed(3)) });
        }
        group.forEach((design, d) => {
            if (!usedD.has(d)) unmatched.push({ programId: design.programId, reason: `строка в ${sheet} не найдена` });
        });
    }
    matches.sort((a, b) => a.programId.localeCompare(b.programId));
    return { matches, unmatched };
}

/** Единый справочник уровней `program.level` (решение пользователя 21.11): заменяет «Колледж», «Бак» и т.п. */
export const PROGRAM_LEVELS = ['СПО', 'БАК', 'СПЦ', 'МАГ', 'АСП', 'ОРД'] as const;

/**
 * Справочник вузов `org.name`: вузы дизайна и вузы/филиалы из заголовков листов и блоков ЦП (пачки 05–09).
 * Лист/блок -> вуз: МТИ, МАП; ЮФУ/БГИ/СПИГ — БГИ, СПИГ, ЮФУ, ВИВТ; Филиалы — по заголовку филиала; Дубай — «Синергия Дубай».
 */
export const ORG_NAMES = [
    'Синергия',
    'МТИ',
    'МАП',
    'БГИ',
    'СПИГ',
    'ЮФУ',
    'ВИВТ',
    'Синергия Омск',
    'Синергия Черкесск',
    'Цифровой колледж Синергия Якутск',
    'Колледж цифровых профессий Синергия Мурманск',
    'Академия Синергия Барнаул',
    'Академия Синергия Воронеж',
    'Академия Синергия Самара',
    'Академия Синергия Челябинск',
    'Синергия Дубай',
] as const;

/** Справочники с утверждённым списком значений: берутся отсюда, а не из строк дизайна (валидатор отклоняет старые написания). */
export const CANONICAL_DICTIONARY: Readonly<Record<string, readonly string[]>> = {
    'program.level': PROGRAM_LEVELS,
    'org.name': ORG_NAMES,
};

/** Словарь эксперта для полей-справочников: фактические значения строк дизайна (`dictionary-values.json`). */
export interface DictionaryValues {
    /** Поле -> допустимые значения (`CANONICAL_DICTIONARY` или ровно как в строках дизайна, без новых написаний). */
    readonly fields: Record<string, string[]>;
    /** Сочетания «Вуз / Уровень» строк дизайна с листом прайса ЦП, откуда такие программы. */
    readonly combinations: { org: string; level: string; sheet: string; programs: string[] }[];
}

/**
 * Допустимые значения справочников (тип поля `справочник`, кроме служебных): утверждённые списки
 * `CANONICAL_DICTIONARY`, для остальных — значения строк дизайна: агенты извлечения
 * выводят «Вуз» и «Уровень» из контекста строки и берут написание только отсюда, валидатор отклоняет остальное.
 */
export function dictionaryValuesOf(grid: SheetGrid, fields: readonly { id: string; type: string }[]): DictionaryValues {
    const designs = designProgramsOf(grid);
    const ids = fields.filter((f) => /справочник/i.test(f.type) && !f.id.startsWith('service.')).map((f) => f.id);
    const values: Record<string, string[]> = {};
    for (const id of ids) {
        const canonical = CANONICAL_DICTIONARY[id];
        if (canonical) {
            values[id] = [...canonical];
            continue;
        }
        const seen: string[] = [];
        for (const d of designs) {
            const v = (d.values[id] ?? '').trim();
            if (v !== '' && !seen.includes(v)) seen.push(v);
        }
        values[id] = seen;
    }
    const combinations: DictionaryValues['combinations'] = [];
    for (const d of designs) {
        const org = d.org.trim();
        const level = d.level.trim();
        if (org === '' && level === '') continue;
        const found = combinations.find((c) => c.org === org && c.level === level);
        if (found) found.programs.push(d.programId);
        else combinations.push({ org, level, sheet: designSheetOf(org, level) ?? '', programs: [d.programId] });
    }
    return { fields: values, combinations };
}
