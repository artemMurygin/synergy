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
            } as never),
            'd',
            link,
        );
        expect(r.blocks[0].text!.removedLines).toEqual([]);
        expect(r.blocks[0].text!.addedLines).toEqual(['a', 'b']);
        expect(r.blocks[0].textLines).toEqual(['x', 'y']);
    });

    it('limits textLines to 12 with total', () => {
        const r = presentCard(card({ textLines: lines(30) } as never), 'd', link);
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
    });
});
