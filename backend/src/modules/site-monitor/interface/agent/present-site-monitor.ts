/* eslint-disable @typescript-eslint/explicit-function-return-type -- inferred view shapes and test fixtures */
import type { ChangeCard } from '../../application/get-change-card.use-case';
import type {
    AddedPagesView,
    PageHistoryItemView,
    PeriodCardItemView,
    ReliabilityView,
    RemovedPagesView,
    RunListItemView,
    RunOverviewView,
} from '../../application/views/site-monitor-report.views';
import type { PortalReportTarget } from './portal-report-link';

/** Строит ссылку на портал; `null` — адрес портала не настроен. */
export type LinkBuilder = (target: PortalReportTarget) => string | null;

export const PRESENT_LIMITS = {
    textLines: 12,
    lineChars: 300,
    blocks: 15,
    pages: 20,
    links: 20,
    imageNames: 10,
    sections: 20,
    examples: 20,
    outsideLines: 12,
    meta: 20,
} as const;

export type PresentLimits = { -readonly [K in keyof typeof PRESENT_LIMITS]: number };

/**
 * Уровни сокращения карточки: если карточка с пределами по умолчанию не влезает в предел символов,
 * инструмент пробует следующий уровень (меньше строк и ссылок, короче строки).
 */
export const CARD_PRESENT_LEVELS: readonly PresentLimits[] = [
    PRESENT_LIMITS,
    {
        ...PRESENT_LIMITS,
        textLines: 6,
        lineChars: 200,
        links: 8,
        blocks: 10,
        pages: 10,
        outsideLines: 4,
        meta: 10,
    },
    {
        ...PRESENT_LIMITS,
        textLines: 3,
        lineChars: 120,
        links: 3,
        blocks: 6,
        pages: 5,
        imageNames: 3,
        outsideLines: 2,
        meta: 5,
    },
    {
        ...PRESENT_LIMITS,
        textLines: 1,
        lineChars: 80,
        links: 0,
        blocks: 3,
        pages: 3,
        imageNames: 0,
        outsideLines: 1,
        meta: 3,
    },
];

/** Признак «что-то сокращено по пределам представления». */
interface Cuts {
    hit: boolean;
}

function withLink<T extends object>(value: T, url: string | null): T & { link?: string } {
    return url === null ? value : { ...value, link: url };
}

function truncate(line: string, max: number, cuts: Cuts): string {
    if (line.length <= max) return line;
    cuts.hit = true;
    return `${line.slice(0, Math.max(0, max - 1))}…`;
}

function sortedBy<T>(items: readonly T[], size: (item: T) => number): T[] {
    return [...items].sort((a, b) => size(b) - size(a));
}

function stringLines(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const SUMMARY_MIN_CHARS = 200;
const PAIR_CONTEXT_DIVISOR = 4;

function commonPrefixLength(left: string, right: string): number {
    const max = Math.min(left.length, right.length);
    let length = 0;
    while (length < max && left[length] === right[length]) length += 1;
    return length;
}

/**
 * Обрезает пару «было / стало»: если обе строки начинаются одинаково и одна длиннее предела,
 * общее начало заменяется на «…», чтобы различие осталось видно.
 */
function clipPair(
    left: string,
    right: string,
    max: number,
    cuts: Cuts,
): { left: string; right: string } {
    if (left.length <= max && right.length <= max) return { left, right };
    const prefix = commonPrefixLength(left, right);
    const context = Math.min(prefix, Math.floor(max / PAIR_CONTEXT_DIVISOR));
    const start = prefix - context;
    if (start <= 0) {
        return { left: truncate(left, max, cuts), right: truncate(right, max, cuts) };
    }
    const shift = (line: string): string => truncate(`…${line.slice(start)}`, max, cuts);
    cuts.hit = true;
    return { left: shift(left), right: shift(right) };
}

function clipPairedLines(
    removed: readonly string[],
    added: readonly string[],
    max: number,
    cuts: Cuts,
): { removed: string[]; added: string[] } {
    const removedOut: string[] = [];
    const addedOut: string[] = [];
    const count = Math.max(removed.length, added.length);
    for (let index = 0; index < count; index += 1) {
        const hasLeft = index < removed.length;
        const hasRight = index < added.length;
        if (hasLeft && hasRight) {
            const pair = clipPair(removed[index], added[index], max, cuts);
            removedOut.push(pair.left);
            addedOut.push(pair.right);
        } else if (hasLeft) {
            removedOut.push(truncate(removed[index], max, cuts));
        } else {
            addedOut.push(truncate(added[index], max, cuts));
        }
    }
    return { removed: removedOut, added: addedOut };
}

function clipOptional(value: string | null, max: number, cuts: Cuts): string | null {
    return value === null ? null : truncate(value, max, cuts);
}

function sideLines(value: unknown, limits: PresentLimits, cuts: Cuts): string[] {
    const all = stringLines(value);
    if (all.length > limits.textLines) cuts.hit = true;
    return all.slice(0, limits.textLines);
}

function limitedLines(
    value: unknown,
    limits: PresentLimits,
    cuts: Cuts,
): { lines: string[]; total: number } {
    return {
        lines: sideLines(value, limits, cuts).map((l) => truncate(l, limits.lineChars, cuts)),
        total: stringLines(value).length,
    };
}

function fileName(src: string): string {
    const path = src.split(/[?#]/)[0].replace(/\/+$/, '');
    const last = path.slice(path.lastIndexOf('/') + 1);
    try {
        return decodeURIComponent(last) || src;
    } catch {
        return last || src;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function imageSide(
    value: unknown,
    limits: PresentLimits,
    cuts: Cuts,
): { count: number; names: string[] } | null {
    if (typeof value === 'number' && Number.isFinite(value)) return { count: value, names: [] };
    if (!Array.isArray(value)) return null;
    const names: string[] = [];
    for (const item of value) {
        if (!isRecord(item)) continue;
        const alt = typeof item.alt === 'string' ? item.alt.trim() : '';
        const src = typeof item.src === 'string' ? item.src : '';
        const name = alt !== '' ? alt : src !== '' ? fileName(src) : '';
        if (name !== '') names.push(name);
    }
    if (names.length > limits.imageNames) cuts.hit = true;
    return {
        count: value.length,
        names: names.slice(0, limits.imageNames).map((n) => truncate(n, limits.lineChars, cuts)),
    };
}

/** Единый вид картинок блока; `undefined` — вид неизвестен, поле опускается. */
function presentImages(
    images: unknown,
    limits: PresentLimits,
    cuts: Cuts,
):
    | { total: number }
    | { removed: { count: number; names: string[] }; added: { count: number; names: string[] } }
    | undefined {
    if (typeof images === 'number' && Number.isFinite(images)) return { total: images };
    if (!isRecord(images)) return undefined;
    const removed = imageSide(images.removed, limits, cuts);
    const added = imageSide(images.added, limits, cuts);
    if (removed === null && added === null) return undefined;
    return {
        removed: removed ?? { count: 0, names: [] },
        added: added ?? { count: 0, names: [] },
    };
}

function cut<T>(items: readonly T[], limit: number, cuts?: Cuts): T[] {
    if (cuts !== undefined && items.length > limit) cuts.hit = true;
    return items.slice(0, limit);
}

const truncatedFlag = (cuts: Cuts): { truncated?: true } => (cuts.hit ? { truncated: true } : {});

export function presentRunDay(item: RunListItemView, link: LinkBuilder) {
    return withLink(
        { ...item, publishedAt: item.publishedAt.toISOString() },
        link({ date: item.date }),
    );
}

export function presentDaySummary(view: RunOverviewView, link: LinkBuilder) {
    const { runId: _runId, publishedAt, sections, ...rest } = view;
    const cuts: Cuts = { hit: false };
    const largest = sortedBy(sections, (s) => s.changedCards + s.added + s.removed);
    return withLink(
        {
            ...rest,
            publishedAt: publishedAt.toISOString(),
            sections: cut(largest, PRESENT_LIMITS.sections, cuts),
            sectionsTotal: sections.length,
            ...truncatedFlag(cuts),
        },
        link({ date: view.date }),
    );
}

export function presentSearchItem(item: PeriodCardItemView, link: LinkBuilder) {
    const { summarySource: _s, shotsCount: _c, ...rest } = item;
    return withLink(rest, link({ date: item.date, card: item.id }));
}

function presentBlockText(
    text: NonNullable<ChangeCard['blocks'][number]['text']>,
    limits: PresentLimits,
    cuts: Cuts,
) {
    const removed = sideLines(text.removedLines, limits, cuts);
    const added = sideLines(text.addedLines, limits, cuts);
    const clipped = clipPairedLines(removed, added, limits.lineChars, cuts);
    return {
        removedLines: clipped.removed,
        removedLinesTotal: stringLines(text.removedLines).length,
        addedLines: clipped.added,
        addedLinesTotal: stringLines(text.addedLines).length,
        removedTotal: text.removedTotal,
        addedTotal: text.addedTotal,
    };
}

function presentBlockLinks(
    links: NonNullable<ChangeCard['blocks'][number]['links']>,
    limits: PresentLimits,
    cuts: Cuts,
) {
    const clipText = <T extends { text: string }>(item: T): T => ({
        ...item,
        text: truncate(item.text, limits.lineChars, cuts),
    });
    return {
        pairs: cut(links.pairs, limits.links, cuts).map(clipText),
        pairsTotal: links.pairs.length,
        removed: cut(links.removed, limits.links, cuts).map(clipText),
        removedTotal: links.removed.length,
        added: cut(links.added, limits.links, cuts).map(clipText),
        addedTotal: links.added.length,
    };
}

function presentBlock(block: ChangeCard['blocks'][number], limits: PresentLimits, cuts: Cuts) {
    const max = limits.lineChars;
    const images = presentImages(block.images, limits, cuts);
    const textLines =
        block.textLines === undefined ? undefined : limitedLines(block.textLines, limits, cuts);
    return {
        key: block.key,
        kind: block.kind,
        title: truncate(block.title, max, cuts),
        heading: clipOptional(block.heading, max, cuts),
        label: clipOptional(block.label, max, cuts),
        text: block.text === null ? null : presentBlockText(block.text, limits, cuts),
        lines: block.lines,
        preview: clipOptional(block.preview, max, cuts),
        links: block.links === null ? null : presentBlockLinks(block.links, limits, cuts),
        ...(images === undefined ? {} : { images }),
        ...(textLines === undefined
            ? {}
            : { textLines: textLines.lines, textLinesTotal: textLines.total }),
    };
}

const OUTSIDE_REMOVED_KEY = 'removed_lines';
const OUTSIDE_ADDED_KEY = 'added_lines';

function limitOutside(value: unknown, limits: PresentLimits, cuts: Cuts): unknown {
    if (typeof value === 'string') return truncate(value, limits.lineChars, cuts);
    if (Array.isArray(value)) {
        return cut(value, limits.outsideLines, cuts).map((item: unknown) =>
            limitOutside(item, limits, cuts),
        );
    }
    if (!isRecord(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
        out[key] = limitOutside(child, limits, cuts);
        if (Array.isArray(child) && child.length > limits.outsideLines) {
            out[`${key}Total`] = child.length;
        }
    }
    return out;
}

function presentOutside(outside: unknown, limits: PresentLimits, cuts: Cuts): unknown {
    if (!isRecord(outside)) return limitOutside(outside, limits, cuts);
    const removedAll = stringLines(outside[OUTSIDE_REMOVED_KEY]);
    const addedAll = stringLines(outside[OUTSIDE_ADDED_KEY]);
    const rest: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(outside)) {
        if (key !== OUTSIDE_REMOVED_KEY && key !== OUTSIDE_ADDED_KEY) rest[key] = child;
    }
    const clipped = clipPairedLines(
        cut(removedAll, limits.outsideLines, cuts),
        cut(addedAll, limits.outsideLines, cuts),
        limits.lineChars,
        cuts,
    );
    const known: Record<string, unknown> = {};
    if (Array.isArray(outside[OUTSIDE_REMOVED_KEY])) {
        known[OUTSIDE_REMOVED_KEY] = clipped.removed;
        known[`${OUTSIDE_REMOVED_KEY}Total`] = removedAll.length;
    }
    if (Array.isArray(outside[OUTSIDE_ADDED_KEY])) {
        known[OUTSIDE_ADDED_KEY] = clipped.added;
        known[`${OUTSIDE_ADDED_KEY}Total`] = addedAll.length;
    }
    const limitedRest = limitOutside(rest, limits, cuts);
    return isRecord(limitedRest) ? { ...limitedRest, ...known } : known;
}

function presentMeta(meta: ChangeCard['meta'], limits: PresentLimits, cuts: Cuts) {
    return cut(meta, limits.meta, cuts).map((entry) => {
        if (entry.old !== null && entry.new !== null) {
            const pair = clipPair(entry.old, entry.new, limits.lineChars, cuts);
            return { ...entry, old: pair.left, new: pair.right };
        }
        return {
            ...entry,
            old: clipOptional(entry.old, limits.lineChars, cuts),
            new: clipOptional(entry.new, limits.lineChars, cuts),
        };
    });
}

export function presentCard(
    card: ChangeCard,
    date: string,
    link: LinkBuilder,
    limits: PresentLimits = PRESENT_LIMITS,
    outsideLimits: PresentLimits = limits,
) {
    const {
        summarySource: _s,
        shotsCount: _c,
        blocks,
        pages,
        meta,
        outside,
        summary,
        title,
        ...rest
    } = card;
    const cuts: Cuts = { hit: false };
    const presentedBlocks = cut(blocks, limits.blocks, cuts).map((block) =>
        presentBlock(block, limits, cuts),
    );
    return withLink(
        {
            ...rest,
            title: truncate(title, limits.lineChars, cuts),
            summary: clipOptional(summary, Math.max(limits.lineChars, SUMMARY_MIN_CHARS), cuts),
            pages: cut(pages, limits.pages, cuts).map((page) => ({
                ...page,
                title: truncate(page.title, limits.lineChars, cuts),
            })),
            pagesTotal: pages.length,
            meta: presentMeta(meta, limits, cuts),
            metaTotal: meta.length,
            outside: presentOutside(outside, outsideLimits, cuts),
            blocks: presentedBlocks,
            blocksTotal: blocks.length,
            ...truncatedFlag(cuts),
        },
        link({ date, card: card.id }),
    );
}

export function presentAddedPages(view: AddedPagesView, date: string, link: LinkBuilder) {
    const cuts: Cuts = { hit: false };
    return withLink(
        {
            items: view.items,
            sections: cut(
                sortedBy(view.sections, (s) => s.count),
                PRESENT_LIMITS.sections,
                cuts,
            ),
            sectionsTotal: view.sections.length,
            ...truncatedFlag(cuts),
        },
        link({ date, tab: 'added' }),
    );
}

export function presentRemovedPages(view: RemovedPagesView, date: string, link: LinkBuilder) {
    const cuts: Cuts = { hit: false };
    return withLink(
        {
            items: view.items,
            sections: cut(
                sortedBy(view.sections, (s) => s.count),
                PRESENT_LIMITS.sections,
                cuts,
            ),
            sectionsTotal: view.sections.length,
            reasons: view.reasons,
            ...truncatedFlag(cuts),
        },
        link({ date, tab: 'removed' }),
    );
}

export function presentHistoryEvent(item: PageHistoryItemView, link: LinkBuilder) {
    const target: PortalReportTarget =
        item.event === 'changed' && item.cardKey !== undefined
            ? { date: item.date, card: item.cardKey }
            : item.event === 'added'
              ? { date: item.date, tab: 'added' }
              : item.event === 'removed'
                ? { date: item.date, tab: 'removed' }
                : { date: item.date };
    return withLink({ ...item }, link(target));
}

export function presentReliability(view: ReliabilityView, date: string, link: LinkBuilder) {
    const cuts: Cuts = { hit: false };
    return withLink(
        {
            ...view,
            notDownloaded: cut(view.notDownloaded, PRESENT_LIMITS.examples, cuts),
            notDownloadedTotal: view.notDownloaded.length,
            doubtful: cut(view.doubtful, PRESENT_LIMITS.examples, cuts),
            doubtfulTotal: view.doubtful.length,
            ...truncatedFlag(cuts),
        },
        link({ date, tab: 'reliability' }),
    );
}
