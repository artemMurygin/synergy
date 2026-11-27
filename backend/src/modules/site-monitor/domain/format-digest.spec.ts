import { describe, expect, it } from 'vitest';
import { formatDigest, type DigestInput } from './format-digest';

const URL = 'https://portal.example.ru/site-monitor/2026-11-26';

function input(overrides: Partial<DigestInput> = {}): DigestInput {
    return {
        overview: {
            date: '2026-11-26',
            oldDate: '2026-11-24',
            pagesChecked: 13346,
            tabs: { changed: { pages: 446, cards: 309 }, added: 26, removed: 0 },
            tags: [
                { tag: 'новый контент', cards: 5 },
                { tag: 'удалён контент', cards: 0 },
                { tag: 'изменён текст', cards: 120 },
                { tag: 'исправление ссылок', cards: 0 },
                { tag: 'техническое', cards: 184 },
            ],
        },
        topCards: [
            { title: 'Бакалавриат', summary: 'Обновлены сроки приёма' },
            { title: 'Контакты', summary: null },
        ],
        reliability: { notDownloaded: 1, doubtful: 6 },
        reportUrl: URL,
        ...overrides,
    };
}

describe('formatDigest', () => {
    it('writes dates in Russian and groups thousands', () => {
        const text = formatDigest(input());
        expect(text).toContain('26 ноября 2026');
        expect(text).toContain('24 ноября 2026');
        expect(text).toContain('13 346');
        expect(text).toContain('26');
        expect(text).toContain('446');
        expect(text).toContain('309');
    });

    it('lists only non-zero tags in the spec order', () => {
        const text = formatDigest(input());
        expect(text).not.toContain('удалён контент');
        expect(text).not.toContain('исправление ссылок');
        const order = ['новый контент', 'изменён текст', 'техническое'].map((t) => text.indexOf(t));
        expect(order.every((i) => i >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('shows cards with descriptions and omits missing descriptions', () => {
        const text = formatDigest(input());
        expect(text).toContain('Бакалавриат');
        expect(text).toContain('Обновлены сроки приёма');
        expect(text).toContain('Контакты');
    });

    it('limits cards to 3 and descriptions to 200 characters', () => {
        const long = 'я'.repeat(500);
        const text = formatDigest(
            input({
                topCards: [1, 2, 3, 4, 5].map((n) => ({
                    title: `Карточка ${String(n)}`,
                    summary: long,
                })),
            }),
        );
        expect(text).toContain('Карточка 3');
        expect(text).not.toContain('Карточка 4');
        expect(text).not.toContain('я'.repeat(201));
        expect(text).toContain('я'.repeat(150));
    });

    it('warns about reliability with counts and is silent when clean', () => {
        expect(formatDigest(input())).toContain('1 не скачалась, 6 под сомнением');
        const clean = formatDigest(input({ reliability: { notDownloaded: 0, doubtful: 0 } }));
        expect(clean).not.toContain('под сомнением');
        expect(clean).not.toContain('не скачал');
    });

    it('links to the report', () => {
        expect(formatDigest(input())).toContain(URL);
    });

    it('says nothing changed when there are no new, removed or changed pages', () => {
        const text = formatDigest(
            input({
                overview: {
                    date: '2026-11-26',
                    oldDate: '2026-11-24',
                    pagesChecked: 13346,
                    tabs: { changed: { pages: 0, cards: 0 }, added: 0, removed: 0 },
                    tags: [],
                },
                topCards: [],
            }),
        );
        expect(text).toContain('изменений не найдено');
        expect(text).toContain('13 346');
        expect(text).toContain(URL);
    });

    it('escapes HTML in titles and descriptions', () => {
        const text = formatDigest(
            input({ topCards: [{ title: '<b>Страница</b> & ко', summary: 'a < b' }] }),
        );
        expect(text).toContain('&lt;b&gt;Страница&lt;/b&gt; &amp; ко');
        expect(text).toContain('a &lt; b');
        expect(text).not.toContain('<b>Страница');
    });

    it('fits into 4096 characters, shortening descriptions before dropping cards', () => {
        const title = 'Т'.repeat(100);
        const summary = '<'.repeat(200);
        const text = formatDigest(
            input({
                topCards: [1, 2, 3].map(() => ({ title, summary })),
            }),
        );
        expect(text.length).toBeLessThanOrEqual(4096);
        expect(text.split(title).length - 1).toBe(3);
    });

    it('drops cards when even titles do not fit', () => {
        const title = '&'.repeat(150);
        const text = formatDigest(
            input({ topCards: [1, 2, 3].map(() => ({ title, summary: '&'.repeat(200) })) }),
            { maxLength: 700 },
        );
        expect(text.length).toBeLessThanOrEqual(700);
        expect(text).toContain(URL);
    });
});
