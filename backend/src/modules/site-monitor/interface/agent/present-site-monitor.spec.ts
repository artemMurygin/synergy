/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-non-null-assertion, @typescript-eslint/strict-boolean-expressions -- inferred view shapes and test fixtures */
import { describe, expect, it } from 'vitest';
import type { ChangeCard } from '../../application/get-change-card.use-case';
import type {
    PageHistoryItemView,
    PeriodCardItemView,
    ReliabilityView,
    RunListItemView,
    RunOverviewView,
} from '../../application/views/site-monitor-report.views';
import {
    CARD_PRESENT_LEVELS,
    presentAddedPages,
    presentCard,
    presentDaySummary,
    presentHistoryEvent,
    presentReliability,
    presentRemovedPages,
    presentRunDay,
    presentSearchItem,
    type LinkBuilder,
} from './present-site-monitor';

const link: LinkBuilder = (t) =>
    `L/${t.date}${t.tab ? `?tab=${t.tab}` : ''}${t.card ? `?card=${t.card}` : ''}`;
const noLink: LinkBuilder = () => null;

const lines = (n: number, prefix = 'l') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

function card(
    over: Partial<ChangeCard['blocks'][number]> = {},
    cardOver: Partial<ChangeCard> = {},
): ChangeCard {
    return {
        id: 'c1',
        title: 'T',
        url: 'https://synergy.ru/a',
        pagesCount: 1,
        section: '/a',
        tag: 'text' as never,
        summary: 's',
        summarySource: 'model',
        changesCount: 1,
        shotsCount: 2,
        pages: [{ url: 'https://synergy.ru/a', title: 'A' }],
        meta: [],
        outside: null,
        blocks: [
            {
                key: 'b1',
                kind: 'changed',
                title: 'B',
                heading: null,
                label: null,
                text: null,
                lines: null,
                preview: null,
                links: null,
                images: null,
                shots: { old: { url: '/x', expiresAt: new Date() }, new: null },
                ...over,
            },
        ],
        ...cardOver,
    };
}

describe('presentRunDay', () => {
    const item: RunListItemView = {
        date: '2026-11-30',
        oldDate: '2026-11-29',
        pagesChecked: 10,
        added: 1,
        removed: 2,
        changed: 3,
        cards: 4,
        reliabilityIssues: 0,
        publishedAt: new Date('2026-11-30T05:00:00Z'),
    };

    it('serializes date and adds link', () => {
        const r = presentRunDay(item, link);
        expect(r.publishedAt).toBe('2026-11-30T05:00:00.000Z');
        expect(r.link).toBe('L/2026-11-30');
        expect(r.cards).toBe(4);
    });

    it('omits link when builder returns null', () => {
        expect('link' in presentRunDay(item, noLink)).toBe(false);
    });
});

describe('presentDaySummary', () => {
    const view = {
        runId: 'r',
        date: '2026-11-30',
        oldDate: null,
        pagesChecked: 5,
        publishedAt: new Date('2026-11-30T05:00:00Z'),
        tabs: { changed: { pages: 1, cards: 1 }, added: 1, removed: 1, reliability: 1 },
        tags: [],
        sections: Array.from({ length: 25 }, (_, i) => ({
            section: `/s${i}`,
            changedCards: 1,
            added: 0,
            removed: 0,
        })),
        descriptions: { model: 1, template: 0, none: 0 },
    } as unknown as RunOverviewView;

    it('sorts sections by size, largest first, and flags the cut', () => {
        const sized = {
            ...view,
            sections: Array.from({ length: 25 }, (_, i) => ({
                section: `/s${i}`,
                changedCards: i % 5,
                added: i,
                removed: 0,
            })),
        };
        const r = presentDaySummary(sized, link);
        const sizes = r.sections.map((x) => x.changedCards + x.added + x.removed);
        expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
        expect(r.sections[0].section).toBe('/s24');
        expect(r.sections.some((x) => x.section === '/s0')).toBe(false);
        expect(r.truncated).toBe(true);
    });

    it('does not flag truncated when everything fits', () => {
        const r = presentDaySummary({ ...view, sections: [] }, link);
        expect('truncated' in r).toBe(false);
    });

    it('limits sections to 20 with total, hides runId', () => {
        const r = presentDaySummary(view, link);
        expect(r.sections).toHaveLength(20);
        expect(r.sectionsTotal).toBe(25);
        expect('runId' in r).toBe(false);
        expect(r.link).toBe('L/2026-11-30');
    });
});

describe('presentSearchItem', () => {
    const item = {
        id: 'k1',
        title: 'T',
        url: 'u',
        pagesCount: 1,
        section: '/s',
        tag: 'text',
        summary: null,
        summarySource: 'template',
        changesCount: 2,
        shotsCount: 3,
        date: '2026-11-28',
    } as unknown as PeriodCardItemView;

    it('drops service fields and links to card', () => {
        const r = presentSearchItem(item, link);
        expect('summarySource' in r).toBe(false);
        expect('shotsCount' in r).toBe(false);
        expect(r.link).toBe('L/2026-11-28?card=k1');
        expect(r.date).toBe('2026-11-28');
    });
});

describe('presentCard', () => {
    it('removes snapshots, shotsCount and summarySource', () => {
        const r = presentCard(card(), '2026-11-30', link);
        expect('summarySource' in r).toBe(false);
        expect('shotsCount' in r).toBe(false);
        expect('shots' in r.blocks[0]).toBe(false);
        expect(r.link).toBe('L/2026-11-30?card=c1');
    });

    it('omits link for null builder', () => {
        expect('link' in presentCard(card(), '2026-11-30', noLink)).toBe(false);
    });

    it('limits text lines to 12 per side, truncates to 300 chars', () => {
        const long = 'x'.repeat(400);
        const r = presentCard(
            card({
                text: {
                    removedLines: [long, ...lines(20)],
                    addedLines: lines(5),
                    removedTotal: 21,
                    addedTotal: 5,
                },
            }),
            'd',
            link,
        );
        const text = r.blocks[0].text!;
        expect(text.removedLines).toHaveLength(12);
        expect(text.removedLines[0]).toHaveLength(300);
        expect(text.removedLines[0].endsWith('…')).toBe(true);
        expect(text.removedLinesTotal).toBe(21);
        expect(text.addedLines).toHaveLength(5);
        expect(text.addedLinesTotal).toBe(5);
    });

    it('keeps only string items of unknown line arrays', () => {
        const r = presentCard(
            card({
                text: {
                    removedLines: 'oops',
                    addedLines: ['a', 1, null, 'b'],
                    removedTotal: 0,
                    addedTotal: 2,
                },
                textLines: ['x', { a: 1 }, 'y'],
            }),
            'd',
            link,
        );
        expect(r.blocks[0].text!.removedLines).toEqual([]);
        expect(r.blocks[0].text!.addedLines).toEqual(['a', 'b']);
        expect(r.blocks[0].textLines).toEqual(['x', 'y']);
    });

    it('limits textLines to 12 with total', () => {
        const r = presentCard(card({ textLines: lines(30) }), 'd', link);
        expect(r.blocks[0].textLines).toHaveLength(12);
        expect(r.blocks[0].textLinesTotal).toBe(30);
    });

    it('limits blocks to 15 and pages to 20', () => {
        const base = card();
        const blocks = Array.from({ length: 18 }, (_, i) => ({ ...base.blocks[0], key: `b${i}` }));
        const pages = Array.from({ length: 25 }, (_, i) => ({ url: `u${i}`, title: `t${i}` }));
        const r = presentCard({ ...base, blocks, pages }, 'd', link);
        expect(r.blocks).toHaveLength(15);
        expect(r.blocksTotal).toBe(18);
        expect(r.pages).toHaveLength(20);
        expect(r.pagesTotal).toBe(25);
    });

    it('limits each kind of links to 20', () => {
        const mk = (n: number, p: string) =>
            Array.from({ length: n }, (_, i) => ({ text: `${p}${i}`, href: `h${i}` }));
        const r = presentCard(
            card({
                links: {
                    pairs: Array.from({ length: 22 }, (_, i) => ({
                        text: `t${i}`,
                        old: 'o',
                        new: 'n',
                    })),
                    removed: mk(21, 'r'),
                    added: mk(3, 'a'),
                },
            }),
            'd',
            link,
        );
        const links = r.blocks[0].links!;
        expect(links.pairs).toHaveLength(20);
        expect(links.pairsTotal).toBe(22);
        expect(links.removed).toHaveLength(20);
        expect(links.removedTotal).toBe(21);
        expect(links.added).toHaveLength(3);
        expect(links.addedTotal).toBe(3);
    });

    it('presents images from lists with alt or file name', () => {
        const r = presentCard(
            card({
                images: {
                    removed: [
                        { src: 'https://synergy.ru/img/a.png?v=1', alt: '' },
                        { src: '/x/b.jpg', alt: 'Баннер' },
                    ],
                    added: Array.from({ length: 12 }, (_, i) => ({
                        src: `/i/${i}.png`,
                        alt: null,
                    })),
                },
            }),
            'd',
            link,
        );
        expect(r.blocks[0].images).toEqual({
            removed: { count: 2, names: ['a.png', 'Баннер'] },
            added: { count: 12, names: Array.from({ length: 10 }, (_, i) => `${i}.png`) },
        });
    });

    it('presents numeric image sides and a plain number', () => {
        const a = presentCard(card({ images: { removed: 3, added: 1 } }), 'd', link);
        expect(a.blocks[0].images).toEqual({
            removed: { count: 3, names: [] },
            added: { count: 1, names: [] },
        });
        const b = presentCard(card({ images: 7 }), 'd', link);
        expect(b.blocks[0].images).toEqual({ total: 7 });
    });

    it('omits images for null and unknown shapes', () => {
        for (const images of [null, 'x', { foo: 1 }, [1, 2]]) {
            const r = presentCard(card({ images }), 'd', link);
            expect('images' in r.blocks[0]).toBe(false);
        }
    });
});

describe('presentCard: outside and meta', () => {
    const outsideLines = (n: number, prefix: string) =>
        Array.from({ length: n }, (_, i) => `${prefix}${i}`);

    it('limits removed_lines and added_lines of outside on every level', () => {
        const outside = {
            removed_lines: outsideLines(150, 'r'),
            added_lines: outsideLines(150, 'a'),
        };
        const expected = [12, 4, 2, 1];
        CARD_PRESENT_LEVELS.forEach((level, index) => {
            const r = presentCard(card({}, { outside }), 'd', link, level);
            const out = r.outside as Record<string, unknown>;
            expect(out.removed_lines).toHaveLength(expected[index]);
            expect(out.added_lines).toHaveLength(expected[index]);
            expect(out.removed_linesTotal).toBe(150);
            expect(out.added_linesTotal).toBe(150);
            expect(r.truncated).toBe(true);
        });
    });

    it('limits other arrays of outside at any depth with a total', () => {
        const outside = { text_diff: { units: Array.from({ length: 400 }, (_, i) => ({ i })) } };
        const r = presentCard(card({}, { outside }), 'd', link);
        const diff = (r.outside as { text_diff: Record<string, unknown> }).text_diff;
        expect(diff.units).toHaveLength(12);
        expect(diff.unitsTotal).toBe(400);
        expect(r.truncated).toBe(true);
    });

    it('keeps a short outside untouched and not flagged', () => {
        const outside = { removed_lines: ['a'], other: { list: [1, 2] } };
        const r = presentCard(card({}, { outside }), 'd', link);
        expect(r.outside).toEqual({
            removed_lines: ['a'],
            removed_linesTotal: 1,
            other: { list: [1, 2] },
        });
        expect('truncated' in r).toBe(false);
    });

    it('limits meta entries with metaTotal, fewer on deeper levels', () => {
        const meta = Array.from({ length: 30 }, (_, i) => ({
            field: `f${i}`,
            old: 'a',
            new: 'b',
        }));
        const r = presentCard(card({}, { meta }), 'd', link);
        expect(r.meta).toHaveLength(20);
        expect(r.metaTotal).toBe(30);
        const deep = presentCard(card({}, { meta }), 'd', link, CARD_PRESENT_LEVELS[1]);
        expect(deep.meta).toHaveLength(10);
    });
});

describe('presentCard: addresses and identifiers are never clipped', () => {
    it('keeps id, key, url, pages url, link hrefs, section whole', () => {
        const long = `https://synergy.ru/${'p'.repeat(600)}`;
        const r = presentCard(
            card(
                {
                    key: `k${'k'.repeat(500)}`,
                    links: {
                        pairs: [{ text: 't', old: long, new: `${long}/new` }],
                        removed: [{ text: 't', href: long }],
                        added: [{ text: 't', href: long }],
                    },
                },
                {
                    id: `id${'i'.repeat(500)}`,
                    url: long,
                    section: `/${'s'.repeat(500)}`,
                    pages: [{ url: long, title: 'T' }],
                },
            ),
            'd',
            link,
        );
        expect(r.id).toHaveLength(502);
        expect(r.url).toBe(long);
        expect(r.section).toHaveLength(501);
        expect(r.pages[0].url).toBe(long);
        expect(r.blocks[0].key).toHaveLength(501);
        const links = r.blocks[0].links!;
        expect(links.pairs[0].old).toBe(long);
        expect(links.pairs[0].new).toBe(`${long}/new`);
        expect(links.removed[0].href).toBe(long);
        expect(links.added[0].href).toBe(long);
        expect('truncated' in r).toBe(false);
    });

    it('clips listed text fields: title, summary, heading, label, preview, link text, names', () => {
        const long = 'я'.repeat(500);
        const r = presentCard(
            card(
                {
                    title: long,
                    heading: long,
                    label: long,
                    preview: long,
                    links: { pairs: [], removed: [{ text: long, href: 'h' }], added: [] },
                    images: { removed: [{ src: 'x', alt: long }], added: [] },
                },
                { title: long, summary: long, meta: [{ field: 'f', old: long, new: null }] },
            ),
            'd',
            link,
        );
        expect(r.title).toHaveLength(300);
        expect(r.summary).toHaveLength(300);
        const block = r.blocks[0];
        expect(block.title).toHaveLength(300);
        expect(block.heading).toHaveLength(300);
        expect(block.label).toHaveLength(300);
        expect(block.preview).toHaveLength(300);
        expect(block.links!.removed[0].text).toHaveLength(300);
        expect(block.images).toEqual({
            removed: { count: 1, names: [expect.stringMatching(/…$/)] },
            added: { count: 0, names: [] },
        });
        expect(r.meta[0].old).toHaveLength(300);
        expect(r.truncated).toBe(true);
    });

    it('keeps the summary at 200 chars or more on the deepest level', () => {
        const long = 'я'.repeat(500);
        const deepest = CARD_PRESENT_LEVELS[CARD_PRESENT_LEVELS.length - 1];
        const r = presentCard(card({}, { summary: long }), 'd', link, deepest);
        expect(r.summary!.length).toBeGreaterThanOrEqual(200);
        expect(r.summary!.length).toBeLessThan(500);
    });

    it('keeps the difference visible for was/now lines with a long common start', () => {
        const start = 'общее начало '.repeat(60);
        const r = presentCard(
            card({
                text: {
                    removedLines: [`${start}старое значение`, 'короткая'],
                    addedLines: [`${start}новое значение`],
                    removedTotal: 2,
                    addedTotal: 1,
                },
            }),
            'd',
            link,
        );
        const text = r.blocks[0].text!;
        expect(text.removedLines[0]).toContain('старое значение');
        expect(text.addedLines[0]).toContain('новое значение');
        expect(text.removedLines[0].startsWith('…')).toBe(true);
        expect(text.addedLines[0].startsWith('…')).toBe(true);
        expect(text.removedLines[0].length).toBeLessThanOrEqual(300);
        expect(text.removedLines[1]).toBe('короткая');
    });

    it('keeps the difference visible in meta old/new with a long common start', () => {
        const start = 'x'.repeat(400);
        const r = presentCard(
            card({}, { meta: [{ field: 'description', old: `${start}A`, new: `${start}B` }] }),
            'd',
            link,
        );
        expect(r.meta[0].old!.endsWith('A')).toBe(true);
        expect(r.meta[0].new!.endsWith('B')).toBe(true);
        expect(r.meta[0].old!.startsWith('…')).toBe(true);
    });
});

describe('presentAddedPages / presentRemovedPages', () => {
    it('presents added pages with link and limited sections', () => {
        const r = presentAddedPages(
            {
                items: [{ url: 'u', title: 't', section: '/s', lastmod: null, preview: null }],
                sections: Array.from({ length: 22 }, (_, i) => ({ section: `/s${i}`, count: 1 })),
            },
            '2026-11-30',
            link,
        );
        expect(r.items).toHaveLength(1);
        expect(r.sections).toHaveLength(20);
        expect(r.sectionsTotal).toBe(22);
        expect(r.link).toBe('L/2026-11-30?tab=added');
    });

    it('sorts sections of added and removed pages by count and flags the cut', () => {
        const sections = Array.from({ length: 25 }, (_, i) => ({
            section: `/s${i}`,
            count: i + 1,
        }));
        const added = presentAddedPages({ items: [], sections }, 'd', link);
        expect(added.sections.map((x) => x.count)).toEqual(
            Array.from({ length: 20 }, (_, i) => 25 - i),
        );
        expect(added.truncated).toBe(true);
        const removed = presentRemovedPages({ items: [], sections, reasons: [] }, 'd', link);
        expect(removed.sections[0].count).toBe(25);
        expect(removed.truncated).toBe(true);
        const small = presentAddedPages({ items: [], sections: sections.slice(0, 3) }, 'd', link);
        expect('truncated' in small).toBe(false);
    });

    it('presents removed pages with reasons', () => {
        const r = presentRemovedPages(
            {
                items: [{ url: 'u', title: null, section: '/s', reason: 'gone' as never }],
                sections: [],
                reasons: [{ reason: 'gone' as never, count: 1 }],
            },
            '2026-11-30',
            noLink,
        );
        expect(r.reasons).toEqual([{ reason: 'gone', count: 1 }]);
        expect('link' in r).toBe(false);
    });
});

describe('presentHistoryEvent', () => {
    it('links changed events to card, others to tab', () => {
        const changed: PageHistoryItemView = {
            date: '2026-11-20',
            event: 'changed',
            cardKey: 'k',
            tag: 'text' as never,
            summary: 's',
        };
        expect(presentHistoryEvent(changed, link).link).toBe('L/2026-11-20?card=k');
        const added: PageHistoryItemView = { date: '2026-11-21', event: 'added' };
        expect(presentHistoryEvent(added, link).link).toBe('L/2026-11-21?tab=added');
        const removed: PageHistoryItemView = {
            date: '2026-11-22',
            event: 'removed',
            reason: 'gone',
        };
        expect(presentHistoryEvent(removed, link).link).toBe('L/2026-11-22?tab=removed');
        expect('link' in presentHistoryEvent(removed, noLink)).toBe(false);
    });
});

describe('presentReliability', () => {
    it('limits examples to 20 with totals', () => {
        const view: ReliabilityView = {
            notDownloaded: Array.from({ length: 25 }, (_, i) => ({
                url: `u${i}`,
                title: null,
                result: null,
                httpStatus: 500,
            })),
            doubtful: Array.from({ length: 21 }, (_, i) => ({
                url: `d${i}`,
                title: null,
                reasons: [{ code: 'c', text: 't' }],
            })),
            sharedFiltered: { appeared: 1, disappeared: 2, pagesTotal: 3 },
            ignoredByRules: 4,
            descriptions: { model: 1, template: 2, none: 3 },
        };
        const r = presentReliability(view, '2026-11-30', link);
        expect(r.notDownloaded).toHaveLength(20);
        expect(r.notDownloadedTotal).toBe(25);
        expect(r.doubtful).toHaveLength(20);
        expect(r.doubtfulTotal).toBe(21);
        expect(r.ignoredByRules).toBe(4);
        expect(r.link).toBe('L/2026-11-30?tab=reliability');
        expect(r.truncated).toBe(true);
    });

    it('does not flag truncated for short lists', () => {
        const r = presentReliability(
            {
                notDownloaded: [],
                doubtful: [],
                sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
                ignoredByRules: 0,
                descriptions: { model: 0, template: 0, none: 0 },
            },
            '2026-11-30',
            link,
        );
        expect('truncated' in r).toBe(false);
    });
});
