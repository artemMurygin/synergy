import type { InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import { UNNAMED_SHEET } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import { normalizeName, similarity, titleSimilarity } from '../../src/modules/sheets-qa/infrastructure/name-matching';
import {
    LINK_TITLE_MIN_SIMILARITY,
    type LinkRelationRule,
} from '../../src/modules/sheets-qa/sheets-qa.config';
import { hasSheet, sameSheet, sheetKey } from './sheet-names';
import { MB_SHEETS, type MbSheet } from './sources';
import { columnIndex, type BookData } from './types';

export interface MbRow {
    readonly sheet: string;
    readonly row: number;
    readonly title: string;
}

export interface PriceRow {
    readonly sheet: string;
    readonly row: number;
    readonly title: string;
    /** Ячейки строки прайса (A = 0): для связей кроме МБ сверяется текст ячейки со ссылкой (название проекта, профессии). */
    readonly cells?: readonly string[];
}

export interface MbLinkOptions {
    /** Внутренние гиперссылки книги (`readXlsxLinks`). */
    readonly links: readonly InternalLink[];
    readonly rules: readonly LinkRelationRule[];
    /** Строки листов МБ с названиями (для сверки названий и поиска по названиям). */
    readonly mbRows: readonly MbRow[];
    /** `RELATION_OVERRIDES`: `<лист>!<строка>` -> `<лист МБ>!<строка>` или пусто. */
    readonly overrides: Readonly<Record<string, string>>;
    /** Скрытые листы и «МБ ПО » (D11): ссылка на них не ошибка, цель помечается. */
    readonly excludedSheets: ReadonlySet<string>;
}

/**
 * Способ связи (D5):
 * - `по ссылке` — ссылка ведёт на строку МБ с тем же названием;
 * - `по названию (ссылка неверна)` — ссылка ведёт на строку с другим названием, строка найдена по названию;
 * - `переопределение` — `RELATION_OVERRIDES` sheets-qa (ссылки нет);
 * - `по названиям` — ссылки нет (или она ведёт на неучитываемый лист), строка найдена по названию;
 * - `лист не учитывается` — ссылка ведёт на неучитываемый лист, по названию ничего не найдено;
 * - `нет МБ` — строки МБ нет.
 */
export type MbLinkVia =
    | 'по ссылке'
    | 'по названию (ссылка неверна)'
    | 'переопределение'
    | 'по названиям'
    | 'лист не учитывается'
    | 'нет МБ';

export interface MbLinkResult {
    readonly via: MbLinkVia;
    readonly relation: string;
    readonly targetSheet?: string;
    readonly targetRow?: number;
    /** Куда вела гиперссылка прайса, если она была. */
    readonly link?: { readonly column: string; readonly targetSheet: string; readonly targetRow: number };
    /** Пометка для эксперта (D10): `по названиям`, `лист не учитывается`. */
    readonly note?: string;
    /** Пометка о цели ссылки: `лист не учитывается` (D11). */
    readonly linkNote?: string;
}

export const BY_NAME_NOTE = 'по названиям';
export const EXCLUDED_TARGET_NOTE = 'лист не учитывается';
/** Окрестность ссылки (строк в каждую сторону): после вставки строк в МБ ссылка обычно указывает рядом. */
export const LINK_NEIGHBOURHOOD = 5;
/** Порог совпадения названий и для проверки ссылки, и для поиска: ложная связь хуже отсутствующей. */
const NAME_MATCH_MIN = LINK_TITLE_MIN_SIMILARITY;
const EPSILON = 1e-9;

/** Связи прайса, которые ищутся скриптом: МБ, «МБ квалификация» (qualification_project), «МБ ПО» (profession). */
export const PRICE_RELATIONS = ['methodical_base', 'qualification_project', 'profession'] as const;

/** Пометка связи по ссылке без сверки названия (правило `trustLink`): строку МБ проверяет эксперт. */
export const TRUSTED_LINK_NOTE = 'название не сверено: строка МБ взята по ссылке (правило trustLink)';

function inRows(rule: LinkRelationRule, row: number): boolean {
    return rule.rows === undefined || rule.rows.some(([from, to]) => row >= from && row <= to);
}

function rulesFor(price: PriceRow, rules: readonly LinkRelationRule[], relation: string): LinkRelationRule[] {
    return rules.filter((rule) => sameSheet(rule.sheet, price.sheet) && rule.relation === relation && inRows(rule, price.row));
}

/** Строки листов МБ с названиями; неучитываемые и скрытые листы не берутся. */
export function mbRowsOf(book: BookData, sheets: readonly MbSheet[] = MB_SHEETS): MbRow[] {
    const rows: MbRow[] = [];
    for (const config of sheets) {
        const sheet = book.sheets.find((s) => sameSheet(s.name, config.sheet));
        if (!sheet || sheet.hidden) continue;
        const column = columnIndex(config.titleColumn);
        for (let row = config.firstDataRow; row <= sheet.rows.length; row += 1) {
            const title = (sheet.rows[row - 1]?.[column] ?? '').replace(/\s+/g, ' ').trim();
            if (title) rows.push({ sheet: sheet.name, row, title });
        }
    }
    return rows;
}

interface Scored {
    readonly row: MbRow;
    readonly score: number;
    readonly dice: number;
    readonly distance: number;
}

/** Лучшая строка: выше сходство названий, затем сходство строк целиком, затем ближе к цели ссылки. */
function better(a: Scored, b: Scored | undefined): boolean {
    if (!b) return true;
    if (Math.abs(a.score - b.score) > EPSILON) return a.score > b.score;
    if (Math.abs(a.dice - b.dice) > EPSILON) return a.dice > b.dice;
    return a.distance < b.distance;
}

function bestByName(title: string, candidates: readonly MbRow[], near?: { sheet: string; row: number }): MbRow | undefined {
    const name = normalizeName(title);
    let best: Scored | undefined;
    for (const row of candidates) {
        const score = titleSimilarity(title, row.title);
        if (score < NAME_MATCH_MIN) continue;
        const distance = near && sameSheet(near.sheet, row.sheet) ? Math.abs(near.row - row.row) : Number.MAX_SAFE_INTEGER;
        const scored = { row, score, dice: similarity(name, normalizeName(row.title)), distance };
        if (better(scored, best)) best = scored;
    }
    return best?.row;
}

/**
 * Связь «прайс -> МБ» (D5): строка МБ по ссылке из `LINK_RELATIONS` (как find_related), но название строки
 * всегда сверяется с названием программы: Google не сдвигает ссылки на номер строки при вставке строк в МБ.
 */
export function linkPriceToMb(price: PriceRow, options: MbLinkOptions): MbLinkResult {
    return linkPriceByRelation(price, options, 'methodical_base');
}

/** Связи строки прайса по всем отслеживаемым отношениям (МБ, квалификация, профессия); без правил отношение пропускается. */
export function linkPriceAll(price: PriceRow, options: MbLinkOptions): MbLinkResult[] {
    return PRICE_RELATIONS.filter((relation) => rulesFor(price, options.rules, relation).length > 0).map((relation) =>
        linkPriceByRelation(price, options, relation),
    );
}

/** Ссылка строки прайса для правила: сначала из колонки правила, иначе из любой колонки, ведущей на лист правила. */
function findLink(price: PriceRow, rule: LinkRelationRule, options: MbLinkOptions): InternalLink | undefined {
    const rowLinks = options.links.filter((item) => sameSheet(item.sheet, price.sheet) && item.row === price.row);
    const leadsToRule = (item: InternalLink): boolean =>
        rule.targetSheet !== undefined &&
        (sameSheet(item.targetSheet, rule.targetSheet) ||
            // «МБ ПО » вместо «МБ ПО»: ссылка на неучитываемый двойник листа правила
            (hasSheet(options.excludedSheets, item.targetSheet) && item.targetSheet.trim() === rule.targetSheet.trim()));
    return rowLinks.find((item) => item.column === rule.column) ?? rowLinks.find(leadsToRule);
}

/** Название для сверки: у МБ — название программы, у квалификации и профессии — текст ячейки (если есть). */
function titleFor(price: PriceRow, relation: string, column: string | undefined): PriceRow {
    if (relation === 'methodical_base' || column === undefined) return price;
    const text = (price.cells?.[columnIndex(column)] ?? '').replace(/\s+/g, ' ').trim();
    return text ? { ...price, title: text } : price;
}

export function linkPriceByRelation(row: PriceRow, options: MbLinkOptions, relation: string): MbLinkResult {
    const rules = rulesFor(row, options.rules, relation);
    let price = titleFor(row, relation, rules[0]?.column);
    const ruleSheets = rules.map((rule) => rule.targetSheet).filter((s): s is string => !!s);
    const candidates = options.mbRows.filter((r) => hasSheet(ruleSheets, r.sheet) && !hasSheet(options.excludedSheets, r.sheet));
    const found = (via: MbLinkVia, row: MbRow, extra: Partial<MbLinkResult> = {}): MbLinkResult => ({
        via,
        relation,
        targetSheet: row.sheet,
        targetRow: row.row,
        ...extra,
    });

    for (const rule of rules) {
        const item = findLink(row, rule, options);
        if (!item) continue;
        price = titleFor(row, relation, item.column);
        const targetSheet = item.targetSheet === UNNAMED_SHEET ? (rule.targetSheet ?? item.targetSheet) : item.targetSheet;
        const link = { column: item.column, targetSheet, targetRow: item.targetRow };

        if (hasSheet(options.excludedSheets, targetSheet)) {
            const byName = bestByName(price.title, candidates);
            if (byName) return found('по названиям', byName, { link, note: BY_NAME_NOTE, linkNote: EXCLUDED_TARGET_NOTE });
            return { via: 'лист не учитывается', relation, targetSheet, targetRow: item.targetRow, link, note: EXCLUDED_TARGET_NOTE, linkNote: EXCLUDED_TARGET_NOTE };
        }

        // Ссылка верна, если её строка — лучшая по названию в окрестности (при равенстве выигрывает сама цель):
        // общие слова («Торговое дело / Специалист торгового дела») не должны подтверждать соседнюю программу.
        const near = { sheet: targetSheet, row: item.targetRow };
        const target = options.mbRows.find((r) => sameSheet(r.sheet, targetSheet) && r.row === item.targetRow);
        const sheetRows = candidates.filter((r) => sameSheet(r.sheet, targetSheet));
        const pool = sheetRows.length > 0 ? sheetRows : candidates;
        const around = pool.filter((r) => sameSheet(r.sheet, targetSheet) && Math.abs(r.row - item.targetRow) <= LINK_NEIGHBOURHOOD);
        const nearest = bestByName(price.title, target && !around.includes(target) ? [...around, target] : around, near);
        if (target && nearest === target) return found('по ссылке', target, { link });
        // правило с trustLink (МВА -> «МБ МВА»: короткие названия МБ не сверяются): цель ссылки принимается с пометкой
        if (target && !nearest && (rule as { trustLink?: boolean }).trustLink) return found('по ссылке', target, { link, note: TRUSTED_LINK_NOTE });
        const byName = nearest ?? bestByName(price.title, pool, near);
        if (byName) return found('по названию (ссылка неверна)', byName, { link });
        const fallback = relation === 'methodical_base' ? overrideOf(price, options.overrides) : undefined;
        if (fallback) {
            const [sheet, row] = fallback.split('!');
            return { via: 'переопределение', relation, targetSheet: sheet, targetRow: Number(row), link };
        }
        return { via: 'нет МБ', relation, link };
    }

    const override = relation === 'methodical_base' ? overrideOf(price, options.overrides) : undefined;
    if (override !== undefined) {
        if (override === '') return { via: 'нет МБ', relation };
        const [sheet, row] = override.split('!');
        return { via: 'переопределение', relation, targetSheet: sheet, targetRow: Number(row) };
    }

    const byName = bestByName(price.title, candidates);
    return byName ? found('по названиям', byName, { note: BY_NAME_NOTE }) : { via: 'нет МБ', relation };
}

/** Переопределение по ключу `<лист>!<строка>`; лист сравнивается без «/» (в sheets-qa — xlsx-имена). */
function overrideOf(price: PriceRow, overrides: Readonly<Record<string, string>>): string | undefined {
    const key = Object.keys(overrides).find((k) => {
        const at = k.lastIndexOf('!');
        return sheetKey(k.slice(0, at)) === sheetKey(price.sheet) && Number(k.slice(at + 1)) === price.row;
    });
    return key === undefined ? undefined : overrides[key];
}

/** Перекрещенные ссылки: ссылка строки A ведёт на строку МБ, найденную по названию для строки B, и наоборот. */
export interface CrossedLink {
    readonly relation: string;
    readonly row: number;
    readonly withRow: number;
}

export const crossedNote = (withRow: number): string => `ссылка перекрещена со строкой прайса ${withRow}: её ссылка ведёт на эту строку МБ, а ссылка этой строки — на её`;

/** Пары строк прайса с перекрещенными ссылками на МБ (по каждой строке пары — отдельная запись). */
export function crossedLinks(programs: readonly { readonly row: number; readonly links: readonly MbLinkResult[] }[]): CrossedLink[] {
    const byLinkTarget = new Map<string, { row: number; result: MbLinkResult }>();
    const key = (relation: string, sheet: string, row: number): string => `${relation}\u0000${sheetKey(sheet)}\u0000${row}`;
    for (const p of programs) {
        for (const r of p.links) if (r.link) byLinkTarget.set(key(r.relation, r.link.targetSheet, r.link.targetRow), { row: p.row, result: r });
    }
    const crossed: CrossedLink[] = [];
    for (const p of programs) {
        for (const r of p.links) {
            if (!r.link || r.targetSheet === undefined || r.targetRow === undefined || r.targetRow === r.link.targetRow) continue;
            const other = byLinkTarget.get(key(r.relation, r.targetSheet, r.targetRow));
            if (!other || other.row === p.row) continue;
            const o = other.result;
            if (o.targetSheet !== undefined && sheetKey(o.targetSheet) === sheetKey(r.link.targetSheet) && o.targetRow === r.link.targetRow) {
                crossed.push({ relation: r.relation, row: p.row, withRow: other.row });
            }
        }
    }
    return crossed;
}
