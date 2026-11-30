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

function withLink<T extends object>(value: T, url: string | null): T & { link?: string } {
    return url === null ? value : { ...value, link: url };
}

function truncate(line: string): string {
    return line.length <= PRESENT_LIMITS.lineChars
        ? line
        : `${line.slice(0, PRESENT_LIMITS.lineChars - 1)}…`;
}

function stringLines(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function limitedLines(value: unknown): { lines: string[]; total: number } {
    const all = stringLines(value);
    return { lines: all.slice(0, PRESENT_LIMITS.textLines).map(truncate), total: all.length };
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

function imageSide(value: unknown): { count: number; names: string[] } | null {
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
    return { count: value.length, names: names.slice(0, PRESENT_LIMITS.imageNames) };
}

/** Единый вид картинок блока; `undefined` — вид неизвестен, поле опускается. */
function presentImages(
    images: unknown,
):
    | { total: number }
    | { removed: { count: number; names: string[] }; added: { count: number; names: string[] } }
    | undefined {
    if (typeof images === 'number' && Number.isFinite(images)) return { total: images };
    if (!isRecord(images)) return undefined;
    const removed = imageSide(images.removed);
    const added = imageSide(images.added);
    if (removed === null && added === null) return undefined;
    return {
        removed: removed ?? { count: 0, names: [] },
        added: added ?? { count: 0, names: [] },
    };
}

function cut<T>(items: readonly T[], limit: number): T[] {
    return items.slice(0, limit);
}

export function presentRunDay(item: RunListItemView, link: LinkBuilder) {
    return withLink(
        { ...item, publishedAt: item.publishedAt.toISOString() },
        link({ date: item.date }),
    );
}

export function presentDaySummary(view: RunOverviewView, link: LinkBuilder) {
    const { runId: _runId, publishedAt, sections, ...rest } = view;
    return withLink(
        {
            ...rest,
            publishedAt: publishedAt.toISOString(),
            sections: cut(sections, PRESENT_LIMITS.sections),
            sectionsTotal: sections.length,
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

function presentBlock(block: ChangeCard['blocks'][number]) {
    const { shots: _shots, text, links, images, ...rest } = block;
    const out: Record<string, unknown> = { ...rest };
    out.text =
        text === null
            ? null
            : (() => {
                  const removed = limitedLines(text.removedLines);
                  const added = limitedLines(text.addedLines);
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
                  pairs: cut(links.pairs, PRESENT_LIMITS.links),
                  pairsTotal: links.pairs.length,
                  removed: cut(links.removed, PRESENT_LIMITS.links),
                  removedTotal: links.removed.length,
                  added: cut(links.added, PRESENT_LIMITS.links),
                  addedTotal: links.added.length,
              };
    const presentedImages = presentImages(images);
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

export function presentCard(card: ChangeCard, date: string, link: LinkBuilder) {
    const { summarySource: _s, shotsCount: _c, blocks, pages, ...rest } = card;
    const presentedBlocks = cut(blocks, PRESENT_LIMITS.blocks).map((block) => {
        const presented: PresentedBlock = presentBlock(block);
        const raw = (block as { textLines?: unknown }).textLines;
        if (raw === undefined) return presented;
        const { lines, total } = limitedLines(raw);
        return { ...presented, textLines: lines, textLinesTotal: total };
    });
    return withLink(
        {
            ...rest,
            pages: cut(pages, PRESENT_LIMITS.pages),
            pagesTotal: pages.length,
            blocks: presentedBlocks,
            blocksTotal: blocks.length,
        },
        link({ date, card: card.id }),
    );
}

export function presentAddedPages(view: AddedPagesView, date: string, link: LinkBuilder) {
    return withLink(
        {
            items: view.items,
            sections: cut(view.sections, PRESENT_LIMITS.sections),
            sectionsTotal: view.sections.length,
        },
        link({ date, tab: 'added' }),
    );
}

export function presentRemovedPages(view: RemovedPagesView, date: string, link: LinkBuilder) {
    return withLink(
        {
            items: view.items,
            sections: cut(view.sections, PRESENT_LIMITS.sections),
            sectionsTotal: view.sections.length,
            reasons: view.reasons,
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
    return withLink(
        {
            ...view,
            notDownloaded: cut(view.notDownloaded, PRESENT_LIMITS.examples),
            notDownloadedTotal: view.notDownloaded.length,
            doubtful: cut(view.doubtful, PRESENT_LIMITS.examples),
            doubtfulTotal: view.doubtful.length,
        },
        link({ date, tab: 'reliability' }),
    );
}
