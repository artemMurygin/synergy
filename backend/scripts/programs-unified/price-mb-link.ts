import type { InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import { UNNAMED_SHEET } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import { titleSimilarity } from '../../src/modules/sheets-qa/infrastructure/name-matching';
import {
    LINK_TITLE_MIN_SIMILARITY,
    type LinkRelationRule,
} from '../../src/modules/sheets-qa/sheets-qa.config';

export interface MbRow {
    readonly sheet: string;
    readonly row: number;
    readonly title: string;
}

export interface PriceRow {
    readonly sheet: string;
    readonly row: number;
    readonly title: string;
}

export interface MbLinkOptions {
    /** Гиперссылки прайсовых листов (`readInternalLinks`). */
    readonly links: readonly InternalLink[];
    readonly rules: readonly LinkRelationRule[];
    /** Строки листов МБ с названиями (для сверки названий и поиска по названиям). */
    readonly mbRows: readonly MbRow[];
    /** `RELATION_OVERRIDES`: `<лист>!<строка>` -> `<лист МБ>!<строка>` или пусто. */
    readonly overrides: Readonly<Record<string, string>>;
    /** Скрытые листы и «МБ ПО » (D11): ссылка на них не ошибка, цель помечается. */
    readonly excludedSheets: ReadonlySet<string>;
}

export type MbLinkVia = 'гиперссылка' | 'переопределение' | 'по названиям' | 'нет';

export interface MbLinkResult {
    readonly via: MbLinkVia;
    readonly relation?: string;
    readonly targetSheet?: string;
    readonly targetRow?: number;
    /** Пометка для эксперта (D10): `link target has a different name; verify`, `по названиям`, `лист не учитывается`. */
    readonly note?: string;
}

export const DIFFERENT_NAME_NOTE = 'link target has a different name; verify';
export const BY_NAME_NOTE = 'по названиям';
export const EXCLUDED_TARGET_NOTE = 'лист не учитывается';
/** Порог поиска по названиям выше порога проверки ссылки: ложная связь хуже отсутствующей. */
const NAME_MATCH_MIN = 0.6;

function inRows(rule: LinkRelationRule, row: number): boolean {
    return rule.rows === undefined || rule.rows.some(([from, to]) => row >= from && row <= to);
}

/** Связи прайса, которые ищутся скриптом: МБ, «МБ квалификация» (qualification_project), «МБ ПО» (profession). */
export const PRICE_RELATIONS = ['methodical_base', 'qualification_project', 'profession'] as const;

function rulesFor(price: PriceRow, rules: readonly LinkRelationRule[], relation: string): LinkRelationRule[] {
    return rules.filter((rule) => rule.sheet === price.sheet && rule.relation === relation && inRows(rule, price.row));
}

/**
 * Связь «прайс -> МБ» (D5): сначала гиперссылка из `LINK_RELATIONS` (как find_related), затем
 * переопределение, иначе подбор по названиям с пометкой. Неверные ссылки не исправляются, а помечаются.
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

export function linkPriceByRelation(price: PriceRow, options: MbLinkOptions, relation: string): MbLinkResult {
    const rules = rulesFor(price, options.rules, relation);

    for (const rule of rules) {
        const link = options.links.find(
            (item) => item.sheet === price.sheet && item.column === rule.column && item.row === price.row,
        );
        if (!link) continue;
        const targetSheet =
            link.targetSheet === UNNAMED_SHEET ? (rule.targetSheet ?? link.targetSheet) : link.targetSheet;
        const base = { via: 'гиперссылка', relation: rule.relation, targetSheet, targetRow: link.targetRow } as const;
        if (options.excludedSheets.has(targetSheet)) return { ...base, note: EXCLUDED_TARGET_NOTE };
        const target = options.mbRows.find((r) => r.sheet === targetSheet && r.row === link.targetRow);
        const different =
            rule.title !== undefined &&
            target !== undefined &&
            titleSimilarity(price.title, target.title) < LINK_TITLE_MIN_SIMILARITY;
        return different ? { ...base, note: DIFFERENT_NAME_NOTE } : base;
    }

    const override = relation === 'methodical_base' ? options.overrides[`${price.sheet}!${price.row}`] : undefined;
    if (override !== undefined) {
        if (override === '') return { via: 'нет' };
        const [sheet, row] = override.split('!');
        return { via: 'переопределение', relation: 'methodical_base', targetSheet: sheet, targetRow: Number(row) };
    }

    const targetSheets = new Set(rules.map((rule) => rule.targetSheet).filter((s): s is string => !!s));
    let best: { row: MbRow; score: number } | undefined;
    for (const candidate of options.mbRows) {
        if (!targetSheets.has(candidate.sheet)) continue;
        const score = titleSimilarity(price.title, candidate.title);
        if (score >= NAME_MATCH_MIN && (!best || score > best.score)) best = { row: candidate, score };
    }
    if (!best) return { via: 'нет' };
    return {
        via: 'по названиям',
        relation,
        targetSheet: best.row.sheet,
        targetRow: best.row.row,
        note: BY_NAME_NOTE,
    };
}
