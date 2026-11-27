import { BlockKey } from '../domain/block-key';
import {
    BlockShot,
    ShotSide,
    ShotUnavailableReason,
    SHOT_SIDES,
    type ShotSide as ShotSideValue,
} from '../domain/block-shot';
import { CardKey } from '../domain/card-key';
import { ChangeCard, type ChangeBlock, type SummarySource } from '../domain/change-card';
import { ChangeTag } from '../domain/change-tag';
import { InvalidMonitorReportError } from '../domain/errors';
import type { ReliabilitySummary, RunHeader } from '../domain/monitor-run';
import { ReportDate } from '../domain/report-date';
import {
    RunDraft,
    type AddedPage,
    type ReliabilityPage,
    type RemovedPage,
    type RemovedReason,
} from '../domain/run-draft';
import { SitePath } from '../domain/site-path';
import type { MonitorCardInput, MonitorReportInput } from './monitor-report-input';

/** Сколько нарушений попадает в сообщение об ошибке. */
const MAX_LISTED_VIOLATIONS = 5;

const REMOVED_REASONS: readonly RemovedReason[] = [
    'removed_from_sitemap',
    'http_404',
    'http_410',
    'absent_in_new_snapshot',
];

export interface PlannedShot {
    cardKey: CardKey;
    blockKey: BlockKey;
    side: ShotSideValue;
    /** `null` — снимок ожидается от монитора. */
    unavailable: ShotUnavailableReason | null;
}

export interface MappedMonitorReport {
    date: ReportDate;
    oldDate: ReportDate | null;
    header: RunHeader;
    reliabilitySummary: ReliabilitySummary;
    draft: RunDraft;
    shots: PlannedShot[];
}

/**
 * Чистое отображение тела приёма на содержимое прогона: ранг метки, `search_text`, пути,
 * ожидаемые снимки. Все нарушения собираются и бросаются одной `InvalidMonitorReportError`.
 */
export function mapMonitorReport(report: MonitorReportInput): MappedMonitorReport {
    const violations: string[] = [];
    const attempt = <T>(where: string, build: () => T): T | null => {
        try {
            return build();
        } catch (error) {
            violations.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    };

    const { model, screenshots } = report;
    const date = attempt('model.header.date', () => ReportDate.parse(model.header.date));
    const oldDate =
        model.header.old_date === null
            ? null
            : attempt('model.header.old_date', () => ReportDate.parse(model.header.old_date ?? ''));

    const cards: ChangeCard[] = [];
    const shots: PlannedShot[] = [];
    const seenCards = new Set<string>();

    model.cards.forEach((card, index) => {
        const where = `model.cards[${String(index)}]`;
        if (seenCards.has(card.id)) {
            violations.push(`${where}: Duplicate card id ${card.id}`);
            return;
        }
        seenCards.add(card.id);
        const mapped = mapCard(card, index, report, attempt, violations, where);
        if (mapped === null) return;
        cards.push(mapped);
        shots.push(...planShots(mapped, screenshots[card.id], attempt, where));
    });

    const pagesAdded: AddedPage[] = [];
    model.added.forEach((page, index) => {
        const path = attempt(`model.added[${String(index)}].url`, () => SitePath.from(page.url));
        if (path === null) return;
        pagesAdded.push({
            url: page.url,
            title: page.title,
            path: path.value,
            section: page.section,
            lastmod: page.lastmod,
            preview: page.preview,
        });
    });

    const pagesRemoved: RemovedPage[] = [];
    model.removed.forEach((page, index) => {
        const where = `model.removed[${String(index)}]`;
        const path = attempt(`${where}.url`, () => SitePath.from(page.url));
        const reason = REMOVED_REASONS.find((candidate) => candidate === page.reason);
        if (reason === undefined) violations.push(`${where}.reason: unknown reason ${page.reason}`);
        if (path === null || reason === undefined) return;
        pagesRemoved.push({
            url: page.url,
            title: page.title,
            path: path.value,
            section: page.section,
            reason,
        });
    });

    const { reliability } = model;
    const reliabilityPages: ReliabilityPage[] = [
        ...reliability.notDownloaded.map((page): ReliabilityPage => ({
            kind: 'not_downloaded',
            url: page.url,
            title: page.title,
            result: page.result,
            httpStatus: page.httpStatus,
            reasons: [],
        })),
        ...reliability.doubtful.map((page): ReliabilityPage => ({
            kind: 'doubtful',
            url: page.url,
            title: page.title,
            result: null,
            httpStatus: null,
            reasons: page.reasons.map((reason) => ({ code: reason.code, text: reason.text })),
        })),
    ];

    if (violations.length > 0 || date === null) {
        throw new InvalidMonitorReportError(violations.slice(0, MAX_LISTED_VIOLATIONS).join('; '));
    }

    const { header } = model;
    return {
        date,
        oldDate,
        header: {
            pagesChecked: header.pages_checked,
            added: header.added,
            removed: header.removed,
            changedPages: header.changed,
            cards: header.cards,
            sharedFiltered: { ...reliability.sharedFiltered },
            ignoredByRules: reliability.ignoredByRules,
        },
        reliabilitySummary: {
            notDownloaded: reliability.notDownloaded.length,
            doubtful: reliability.doubtful.length,
        },
        draft: RunDraft.create({ cards, pagesAdded, pagesRemoved, reliabilityPages }),
        shots,
    };
}

type Attempt = <T>(where: string, build: () => T) => T | null;

function mapCard(
    card: MonitorCardInput,
    position: number,
    report: MonitorReportInput,
    attempt: Attempt,
    violations: string[],
    where: string,
): ChangeCard | null {
    const description = report.descriptions[card.id];
    const key = attempt(`${where}.id`, () => CardKey.parse(card.id));
    const tag = attempt(
        description === undefined ? `${where}.tag` : `descriptions.${card.id}.tag`,
        () => ChangeTag.parse(description?.tag ?? card.tag),
    );
    const pages = card.urls.map((page, pageIndex) => {
        const path = attempt(`${where}.urls[${String(pageIndex)}]`, () => SitePath.from(page.url));
        return path === null ? null : { url: page.url, title: page.title, path: path.value };
    });

    const blocks: ChangeBlock[] = [];
    const seenBlocks = new Set<string>();
    card.blocks.forEach((block, blockIndex) => {
        const blockKey = attempt(`${where}.blocks[${String(blockIndex)}].key`, () =>
            BlockKey.parse(block.key),
        );
        if (blockKey === null) return;
        if (seenBlocks.has(blockKey.value)) {
            violations.push(`${where}: Duplicate block key ${blockKey.value}`);
            return;
        }
        seenBlocks.add(blockKey.value);
        blocks.push({
            key: blockKey,
            kind: block.kind,
            title: block.title,
            heading: block.heading,
            label: block.label,
            textDiff: block.textDiff,
            lines: block.lines,
            preview: block.preview,
            textLines: block.textLines,
            links: block.links,
            images: block.images,
        });
    });

    const validPages = pages.filter((page) => page !== null);
    if (key === null || tag === null || validPages.length !== pages.length) return null;

    const summarySource: SummarySource = description?.source ?? 'none';
    const summary = description?.summary ?? null;
    return ChangeCard.create({
        key,
        position,
        tag,
        title: card.title,
        pages: validPages,
        section: card.section,
        summary,
        summarySource,
        changesCount: card.size,
        meta: card.meta.map((change) => ({ ...change })),
        outside: card.outside,
        searchText: buildSearchText(card, summary, validPages),
        blocks,
    });
}

function buildSearchText(
    card: MonitorCardInput,
    summary: string | null,
    pages: { url: string; title: string }[],
): string {
    const parts: string[] = [card.title];
    for (const page of pages) parts.push(page.title, page.url);
    if (summary !== null) parts.push(summary);
    for (const block of card.blocks) {
        parts.push(block.heading, block.label);
        parts.push(...(block.textDiff?.removed_lines ?? []));
        parts.push(...(block.textDiff?.added_lines ?? []));
        parts.push(...(block.textLines ?? []));
    }
    return parts
        .filter((part) => part !== '')
        .join('\n')
        .toLowerCase();
}

/** Снимки только для существующих блоков карточки; лишние стороны и блоки игнорируются, запрещённая сторона — ошибка. */
function planShots(
    card: ChangeCard,
    byBlock: NonNullable<MonitorReportInput['screenshots'][string]> | undefined,
    attempt: Attempt,
    where: string,
): PlannedShot[] {
    if (byBlock === undefined) return [];
    const planned: PlannedShot[] = [];
    for (const block of card.blocks) {
        const sides = byBlock[block.key.value];
        if (sides === undefined) continue;
        for (const side of SHOT_SIDES) {
            const info = sides[side];
            if (info === undefined) continue;
            const shot = attempt(`${where}.screenshots.${block.key.value}.${side}`, () => {
                const unavailable =
                    'unavailable' in info ? ShotUnavailableReason.parse(info.unavailable) : null;
                const side_ = ShotSide.parse(side);
                // Валидирует допустимость стороны для вида блока.
                BlockShot.create({
                    cardKey: card.key,
                    blockKey: block.key,
                    side: side_,
                    unavailable,
                });
                return { cardKey: card.key, blockKey: block.key, side: side_, unavailable };
            });
            if (shot !== null) planned.push(shot);
        }
    }
    return planned;
}
