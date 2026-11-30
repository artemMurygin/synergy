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
} as const;

export type PresentLimits = { -readonly [K in keyof typeof PRESENT_LIMITS]: number };

/**
 * Уровни сокращения карточки: если карточка с пределами по умолчанию не влезает в предел символов,
 * инструмент пробует следующий уровень (меньше строк и ссылок, короче строки).
 */
export const CARD_PRESENT_LEVELS: readonly PresentLimits[] = [
    PRESENT_LIMITS,
    { ...PRESENT_LIMITS, textLines: 6, lineChars: 200, links: 8, blocks: 10, pages: 10 },
    {
        ...PRESENT_LIMITS,
        textLines: 3,
        lineChars: 120,
        links: 3,
        blocks: 6,
        pages: 5,
        imageNames: 3,
    },
    {
        ...PRESENT_LIMITS,
        textLines: 1,
        lineChars: 80,
        links: 0,
        blocks: 3,
        pages: 3,
        imageNames: 0,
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

/** Обрезает длинные строки на любой глубине (с отметкой «…»). */
function clipDeep<T>(value: T, max: number, cuts: Cuts): T {
    if (typeof value === 'string') return truncate(value, max, cuts) as T;
    if (Array.isArray(value)) return value.map((v: unknown) => clipDeep(v, max, cuts)) as T;
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, clipDeep(v, max, cuts)]),
        ) as T;
    }
    return value;
}

function sortedBy<T>(items: readonly T[], size: (item: T) => number): T[] {
    return [...items].sort((a, b) => size(b) - size(a));
}

function stringLines(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function limitedLines(
    value: unknown,
    limits: PresentLimits,
    cuts: Cuts,
): { lines: string[]; total: number } {
    const all = stringLines(value);
    if (all.length > limits.textLines) cuts.hit = true;
    return {
        lines: all.slice(0, limits.textLines).map((l) => truncate(l, limits.lineChars, cuts)),
        total: all.length,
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
    return { count: value.length, names: names.slice(0, limits.imageNames) };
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

type PresentedBlock = ReturnType<typeof presentBlock> & {
    textLines?: string[];
    textLinesTotal?: number;
};

function presentBlock(block: ChangeCard['blocks'][number], limits: PresentLimits, cuts: Cuts) {
    const { shots: _shots, text, links, images, textLines: _tl, ...rest } = block;
    const out: Record<string, unknown> = { ...rest };
    out.text =
        text === null
            ? null
            : (() => {
                  const removed = limitedLines(text.removedLines, limits, cuts);
                  const added = limitedLines(text.addedLines, limits, cuts);
                  return {
                      removedLines: removed.lines,
                      removedLinesTotal: removed.total,
                      addedLines: added.lines,
                      addedLinesTotal: added.total,
                      removedTotal: text.removedTotal,
                      addedTotal: text.addedTotal,
                  };
              })();
    out.links =
        links === null
            ? null
            : {
                  pairs: cut(links.pairs, limits.links, cuts),
                  pairsTotal: links.pairs.length,
                  removed: cut(links.removed, limits.links, cuts),
                  removedTotal: links.removed.length,
                  added: cut(links.added, limits.links, cuts),
                  addedTotal: links.added.length,
              };
    const presentedImages = presentImages(images, limits, cuts);
    if (presentedImages !== undefined) out.images = presentedImages;
    return out as typeof rest & {
        text: null | {
            removedLines: string[];
            removedLinesTotal: number;
            addedLines: string[];
            addedLinesTotal: number;
            removedTotal: number;
            addedTotal: number;
        };
        links: null | {
            pairs: NonNullable<typeof links>['pairs'];
            pairsTotal: number;
            removed: NonNullable<typeof links>['removed'];
            removedTotal: number;
            added: NonNullable<typeof links>['added'];
            addedTotal: number;
        };
        images?: ReturnType<typeof presentImages>;
    };
}

export function presentCard(
    card: ChangeCard,
    date: string,
    link: LinkBuilder,
    limits: PresentLimits = PRESENT_LIMITS,
) {
    const { summarySource: _s, shotsCount: _c, blocks, pages, ...rest } = card;
    const cuts: Cuts = { hit: false };
    const presentedBlocks = cut(blocks, limits.blocks, cuts).map((block) => {
        const presented: PresentedBlock = presentBlock(block, limits, cuts);
        if (block.textLines === undefined) return clipDeep(presented, limits.lineChars, cuts);
        const { lines, total } = limitedLines(block.textLines, limits, cuts);
        return clipDeep(
            { ...presented, textLines: lines, textLinesTotal: total },
            limits.lineChars,
            cuts,
        );
    });
    const body = clipDeep(
        { ...rest, pages: cut(pages, limits.pages, cuts), pagesTotal: pages.length },
        limits.lineChars,
        cuts,
    );
    return withLink(
        {
            ...body,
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
