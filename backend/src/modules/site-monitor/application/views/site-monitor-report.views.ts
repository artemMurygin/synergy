import type { LinkPairs } from '../../domain/link-pairs';
import type { ChangeTagValue } from '../../domain/change-tag';
import type { ShotUnavailableReason } from '../../domain/block-shot';
import type { RemovedReason } from '../../domain/run-draft';
import type { SummarySource } from '../../domain/change-card';

/** Дата отчёта `YYYY-MM-DD`. */
export type ReportDateString = string;

export interface DescriptionShares {
    model: number;
    template: number;
    none: number;
}

export interface PublishedRunView {
    runId: string;
    date: ReportDateString;
    oldDate: ReportDateString | null;
    pagesChecked: number;
    publishedAt: Date;
}

export interface RunListItemView {
    date: ReportDateString;
    oldDate: ReportDateString | null;
    pagesChecked: number;
    added: number;
    removed: number;
    changed: number;
    cards: number;
    reliabilityIssues: number;
    publishedAt: Date;
}

export interface RunListView {
    items: RunListItemView[];
    nextBefore: ReportDateString | null;
}

export interface SectionOverviewView {
    section: string;
    changedCards: number;
    added: number;
    removed: number;
}

export interface RunOverviewView extends PublishedRunView {
    tabs: {
        changed: { pages: number; cards: number };
        added: number;
        removed: number;
        reliability: number;
    };
    tags: { tag: ChangeTagValue; cards: number }[];
    sections: SectionOverviewView[];
    descriptions: DescriptionShares;
}

export interface CardFilter {
    tags?: readonly ChangeTagValue[];
    substantive?: boolean;
    /** Путь раздела; страница проходит, если лежит в нём или глубже. */
    section?: string;
    /** Подстрока без учёта регистра. */
    q?: string;
}

export interface CardListItemView {
    /** card_key монитора. */
    id: string;
    title: string;
    url: string;
    pagesCount: number;
    section: string;
    tag: ChangeTagValue;
    summary: string | null;
    summarySource: SummarySource;
    changesCount: number;
    shotsCount: number;
}

export interface CardListView {
    items: CardListItemView[];
    total: number;
    totalAll: number;
}

/** Состояние снимка стороны; подписанную ссылку строит use case. */
export type ShotView =
    { status: 'available' } | { status: 'unavailable'; reason: ShotUnavailableReason };

export interface BlockView {
    key: string;
    kind: 'changed' | 'added' | 'removed';
    title: string;
    heading: string | null;
    label: string | null;
    text: {
        removedLines: unknown;
        addedLines: unknown;
        removedTotal: number;
        addedTotal: number;
    } | null;
    lines: number | null;
    preview: string | null;
    /** Строки добавленного / удалённого блока. */
    textLines: unknown;
    links: LinkPairs | null;
    images: unknown;
    /** `null`, если сторона не снимается. */
    shots: { old: ShotView | null; new: ShotView | null };
}

export interface CardDetailView extends CardListItemView {
    /** Внутренний id строки карточки (для подписи ссылки на снимок). */
    rowId: string;
    pages: { url: string; title: string }[];
    meta: { field: string; old: string | null; new: string | null }[];
    blocks: BlockView[];
    outside: unknown;
}

export interface AddedPageFilter {
    section?: string;
    q?: string;
}

export interface RemovedPageFilter extends AddedPageFilter {
    reason?: RemovedReason;
}

export interface SectionCountView {
    section: string;
    count: number;
}

export interface AddedPagesView {
    items: {
        url: string;
        title: string | null;
        section: string;
        lastmod: string | null;
        preview: string | null;
    }[];
    sections: SectionCountView[];
}

export interface RemovedPagesView {
    items: { url: string; title: string | null; section: string; reason: RemovedReason }[];
    sections: SectionCountView[];
    reasons: { reason: RemovedReason; count: number }[];
}

export interface ReliabilityView {
    notDownloaded: {
        url: string;
        title: string | null;
        result: string | null;
        httpStatus: number | null;
    }[];
    doubtful: {
        url: string;
        title: string | null;
        reasons: { code: string; text: string }[];
    }[];
    sharedFiltered: { appeared: number; disappeared: number; pagesTotal: number };
    ignoredByRules: number;
    descriptions: DescriptionShares;
}

/** Снимок блока опубликованного прогона; `objectKey = null` — снимок удалён или не загружен. */
export interface PublishedShotView {
    objectKey: string | null;
}

/** Позиция keyset-курсора выдачи за период: дата убывает, остальное растёт. */
export interface PeriodCursor {
    date: ReportDateString;
    tagRank: number;
    position: number;
    cardKey: string;
}

export interface PeriodCardItemView extends CardListItemView {
    date: ReportDateString;
}

export interface PeriodAggregatesView {
    byDate: { date: ReportDateString; cards: number }[];
    byTag: { tag: ChangeTagValue; cards: number }[];
    bySection: { section: string; cards: number }[];
}

export interface PeriodSearchView {
    items: PeriodCardItemView[];
    /** Позиция последнего элемента, если есть ещё; иначе null. */
    next: PeriodCursor | null;
    /** Агрегаты по всем карточкам, прошедшим фильтры (не только по странице). */
    aggregates: PeriodAggregatesView;
}

export type PageHistoryEvent = 'changed' | 'added' | 'removed';

export interface PageHistoryItemView {
    date: ReportDateString;
    event: PageHistoryEvent;
    cardKey?: string;
    tag?: ChangeTagValue;
    summary?: string | null;
    reason?: string;
}

export interface PageHistoryView {
    items: PageHistoryItemView[];
    /** Число событий страницы за период без учёта `limit`. */
    total: number;
}
