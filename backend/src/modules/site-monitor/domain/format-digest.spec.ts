import { describe, expect, it } from 'vitest';
import { formatDigest, type DigestInput } from './format-digest';

const URL = 'https://portal.example.ru/site-monitor/2026-11-26';

function input(overrides: Partial<DigestInput> = {}): DigestInput {
    return {
        overview: {
            date: '2026-11-26',
            oldDate: '2026-11-24',
            pagesChecked: 13346,
            tabs: { changed: { pages: 446 }, added: 26, removed: 0 },
            tags: [
                { tag: 'новый контент', cards: 5 },
                { tag: 'удалён контент', cards: 0 },
                { tag: 'изменён текст', cards: 120 },
                { tag: 'исправление ссылок', cards: 0 },
                { tag: 'техническое', cards: 184 },
            ],
        },
        reportUrl: URL,
        ...overrides,
    };
}

describe('formatDigest', () => {
    it('matches the agreed message layout', () => {
        const text = formatDigest(
            input({
                overview: {
                    date: '2026-12-01',
                    oldDate: '2026-11-30',
                    pagesChecked: 13391,
                    tabs: { changed: { pages: 332 }, added: 4, removed: 0 },
                    tags: [
                        { tag: 'новый контент', cards: 55 },
                        { tag: 'удалён контент', cards: 8 },
                        { tag: 'изменён текст', cards: 31 },
                        { tag: 'исправление ссылок', cards: 146 },
                        { tag: 'техническое', cards: 42 },
                    ],
                },
            }),
        );
        expect(text.replaceAll('\u00a0', ' ')).toBe(
            [
                '<b>Монитор сайта: 1 декабря 2026</b>',
                'Сравнение с 30 ноября 2026',
                'Проверено страниц: 13 391',
                'Новых страниц: 4',
                'Удалённых страниц: 0',
                'Изменённых страниц: 332',
                '',
                'По типам изменений: новый контент: 55; удалён контент: 8; изменён текст: 31; исправление ссылок: 146; техническое: 42',
                '',
                `<a href="${URL}">Открыть детальный отчёт</a>`,
            ].join('\n'),
        );
    });

    it('omits the comparison line when there is no previous snapshot', () => {
        const text = formatDigest(input({ overview: { ...input().overview, oldDate: null } }));
        expect(text).not.toContain('Сравнение с');
    });

    it('writes dates in Russian and groups thousands', () => {
        const text = formatDigest(input());
        expect(text).toContain('26 ноября 2026');
        expect(text).toContain('24 ноября 2026');
        expect(text).toContain('13 346');
        expect(text).toContain('26');
        expect(text).toContain('446');
    });

    it('lists only non-zero tags in the spec order', () => {
        const text = formatDigest(input());
        expect(text).not.toContain('удалён контент');
        expect(text).not.toContain('исправление ссылок');
        const order = ['новый контент', 'изменён текст', 'техническое'].map((t) => text.indexOf(t));
        expect(order.every((i) => i >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('links to the report', () => {
        expect(formatDigest(input())).toContain(`<a href="${URL}">Открыть детальный отчёт</a>`);
    });

    it('says nothing changed when there are no new, removed or changed pages', () => {
        const text = formatDigest(
            input({
                overview: {
                    date: '2026-11-26',
                    oldDate: '2026-11-24',
                    pagesChecked: 13346,
                    tabs: { changed: { pages: 0 }, added: 0, removed: 0 },
                    tags: [],
                },
            }),
        );
        expect(text).toContain('изменений не найдено');
        expect(text).toContain('13 346');
        expect(text).toContain(URL);
    });
});
