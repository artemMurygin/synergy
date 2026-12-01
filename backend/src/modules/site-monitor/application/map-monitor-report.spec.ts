import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InvalidMonitorReportError } from '../domain/errors';
import type { MonitorReportInput } from './monitor-report-input';
import { mapMonitorReport, type PlannedShot } from './map-monitor-report';

function sample(): MonitorReportInput {
    return JSON.parse(
        readFileSync(
            join(__dirname, '../interface/http/__fixtures__/monitor-report.sample.json'),
            'utf8',
        ),
    ) as MonitorReportInput;
}

const [A, B, C] = sample().model.cards.map((card) => card.id);

describe('mapMonitorReport', () => {
    it('maps header, dates and reliability summary', () => {
        const mapped = mapMonitorReport(sample());

        expect(mapped.date.value).toBe('2026-11-26');
        expect(mapped.oldDate?.value).toBe('2026-11-24');
        expect(mapped.header).toEqual({
            pagesChecked: 13346,
            added: 2,
            removed: 1,
            changedPages: 4,
            cards: 3,
            sharedFiltered: { appeared: 3, disappeared: 1, pagesTotal: 40 },
            ignoredByRules: 5,
        });
        expect(mapped.reliabilitySummary).toEqual({ notDownloaded: 1, doubtful: 1 });
    });

    it('computes tag rank, position, paths and summary source of cards', () => {
        const { cards } = mapMonitorReport(sample()).draft;

        expect(cards.map((card) => card.tag.rank)).toEqual([0, 0, 2]);
        expect(cards.map((card) => card.position)).toEqual([0, 1, 2]);
        expect(cards.map((card) => card.summarySource)).toEqual(['model', 'template', 'none']);
        expect(cards[2].summary).toBeNull();
        expect(cards[0].summary).toBe('Цена выросла со 100 до 120 тысяч');
        expect(cards[0].pages.map((page) => page.path)).toEqual([
            '/about/price',
            '/about/price-spo',
        ]);
        expect(cards[0].changesCount).toBe(2);
    });

    it('builds lower-cased search text from titles, urls, summary, headings and lines', () => {
        const { cards } = mapMonitorReport(sample()).draft;
        const text = cards[0].searchText;

        expect(text).toBe(text.toLowerCase());
        for (const part of [
            'стоимость обучения',
            'https://synergy.ru/about/price-spo',
            'цена выросла',
            'цены 2026',
            'таблица',
            'было 100 000',
            'стало 120 000',
        ]) {
            expect(text).toContain(part);
        }
        expect(cards[1].searchText).toContain('первая строка');
    });

    it('creates expected shots and unavailable reasons from screenshots', () => {
        const { shots } = mapMonitorReport(sample());

        expect(shots).toHaveLength(5);
        const pick = (card: string, key: string, side: string): PlannedShot | undefined =>
            shots.find(
                (shot) =>
                    shot.cardKey.value === card &&
                    shot.blockKey.value === key &&
                    shot.side === side,
            );
        expect(pick(A, 'changed:0', 'old')?.unavailable).toBeNull();
        expect(pick(A, 'changed:0', 'new')?.unavailable).toBeNull();
        expect(pick(B, 'added:0', 'new')?.unavailable).toBeNull();
        expect(pick(C, 'changed:0', 'old')?.unavailable).toBe('no_old_html');
        expect(pick(C, 'changed:0', 'new')?.unavailable).toBe('render_error');
        expect(pick(B, 'added:0', 'old')).toBeUndefined();
    });

    it('ignores descriptions and screenshots of absent cards', () => {
        const mapped = mapMonitorReport(sample());

        expect(mapped.draft.cards).toHaveLength(3);
        expect(mapped.shots.every((shot) => [A, B, C].includes(shot.cardKey.value))).toBe(true);
    });

    it('maps added, removed and reliability pages with paths', () => {
        const { draft } = mapMonitorReport(sample());

        expect(draft.pagesAdded.map((page) => page.path)).toEqual(['/programs/new', '/News/Item']);
        expect(draft.pagesRemoved[0]).toMatchObject({ path: '/old-page', reason: 'http_404' });
        expect(draft.reliabilityPages.map((page) => page.kind)).toEqual([
            'not_downloaded',
            'doubtful',
        ]);
    });

    it('does not carry cms-only data', () => {
        const input = sample();
        const mapped = mapMonitorReport(input);

        expect(JSON.stringify(mapped.draft)).not.toContain('CMS-ONLY-MARKER');
    });

    it('rejects duplicate card ids and block keys listing violations', () => {
        const input = sample();
        input.model.cards.push({ ...input.model.cards[0] });
        input.model.cards[1].blocks.push({ ...input.model.cards[1].blocks[0] });

        const run = (): unknown => mapMonitorReport(input);
        expect(run).toThrow(InvalidMonitorReportError);
        expect(run).toThrow(/Duplicate card id/);
        expect(run).toThrow(/Duplicate block key/);
    });

    it('rejects an unknown tag and a bad date', () => {
        const input = sample();
        const description = input.descriptions[A];
        if (description !== undefined) description.tag = 'прочее';
        input.model.header.date = '2026-13-40';

        expect(() => mapMonitorReport(input)).toThrow(/tag/);
        expect(() => mapMonitorReport(input)).toThrow(/date/);
    });

    it('limits the listed violations to the first five', () => {
        const input = sample();
        for (const card of input.model.cards) card.tag = 'прочее';
        input.model.cards.push(...input.model.cards.map((card) => ({ ...card })));

        try {
            mapMonitorReport(input);
            expect.unreachable();
        } catch (error) {
            expect(error).toBeInstanceOf(InvalidMonitorReportError);
            expect((error as Error).message.split('; ').length).toBeLessThanOrEqual(5);
        }
    });

    it('rejects a shot side not allowed for the block kind', () => {
        const input = sample();
        const added = input.screenshots[B]?.['added:0'];
        if (added !== undefined) added.old = { file: 'x.png' };

        expect(() => mapMonitorReport(input)).toThrow(InvalidMonitorReportError);
    });
});
