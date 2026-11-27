/**
 * Тело приёма после Zod (`interface/http/ingest.schemas.ts`): форма модели монитора
 * (`buildModel`) без `cmsOnly`, `programLists`, `cards[].cms`.
 */

export interface MonitorHeaderInput {
    date: string;
    old_date: string | null;
    pages_checked: number;
    added: number;
    removed: number;
    changed: number;
    cards: number;
}

export interface MonitorPageInput {
    url: string;
    title: string;
}

export interface MonitorBlockInput {
    key: string;
    kind: 'changed' | 'added' | 'removed';
    title: string;
    heading: string;
    label: string;
    /** `{ removed_lines, added_lines, removed_total, added_total }` для changed-блока. */
    textDiff: {
        removed_lines?: string[];
        added_lines?: string[];
        [key: string]: unknown;
    } | null;
    lines: number;
    preview: string | null;
    /** added/removed: строки блока. */
    textLines: string[] | null;
    links: {
        removed: { text: string; href: string }[];
        added: { text: string; href: string }[];
    } | null;
    images: unknown;
}

export interface MonitorCardInput {
    id: string;
    title: string;
    /** Метка монитора; метка описания, если оно есть, приоритетнее. */
    tag: string;
    section: string;
    size: number;
    urls: MonitorPageInput[];
    meta: { field: string; old: string | null; new: string | null }[];
    outside: unknown;
    blocks: MonitorBlockInput[];
}

export interface MonitorAddedInput {
    url: string;
    title: string;
    section: string;
    lastmod: string | null;
    preview: string | null;
}

export interface MonitorRemovedInput {
    url: string;
    title: string;
    section: string;
    reason: string;
}

export interface MonitorReliabilityInput {
    notDownloaded: {
        url: string;
        title: string;
        result: string | null;
        httpStatus: number | null;
    }[];
    doubtful: { url: string; title: string; reasons: { code: string; text: string }[] }[];
    sharedFiltered: { appeared: number; disappeared: number; pagesTotal: number };
    ignoredByRules: number;
}

export interface MonitorDescriptionInput {
    summary: string;
    tag: string;
    source: 'model' | 'template';
}

/** Состояние снимка стороны: файл, который монитор пришлёт, или причина отсутствия. */
export type MonitorShotInput = { file: string } | { unavailable: string };

export interface MonitorReportInput {
    schemaVersion: 1;
    model: {
        header: MonitorHeaderInput;
        cards: MonitorCardInput[];
        added: MonitorAddedInput[];
        removed: MonitorRemovedInput[];
        reliability: MonitorReliabilityInput;
    };
    /** По `card.id`. */
    descriptions: Partial<Record<string, MonitorDescriptionInput>>;
    /** По `card.id` → `block.key` → сторона. */
    screenshots: Partial<
        Record<string, Partial<Record<string, { old?: MonitorShotInput; new?: MonitorShotInput }>>>
    >;
}
