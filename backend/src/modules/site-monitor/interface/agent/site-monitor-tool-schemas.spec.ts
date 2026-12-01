import { describe, expect, it } from 'vitest';
import {
    DaySummaryInput,
    GetCardInput,
    ListDaysInput,
    PageHistoryInput,
    PagesInput,
    ReliabilityInput,
    SearchChangesInput,
    SITE_MONITOR_TOOL_JSON_SCHEMAS,
    formatInputError,
    normalizeSitePage,
} from './site-monitor-tool-schemas';

describe('input schemas', () => {
    it('list_days: optional before and limit 1..100', () => {
        expect(ListDaysInput.safeParse({}).success).toBe(true);
        expect(ListDaysInput.safeParse({ before: '2026-11-20', limit: 100 }).success).toBe(true);
        expect(ListDaysInput.safeParse({ limit: 0 }).success).toBe(false);
        expect(ListDaysInput.safeParse({ limit: 101 }).success).toBe(false);
        expect(ListDaysInput.safeParse({ before: '20.11.2026' }).success).toBe(false);
    });

    it('day_summary: date or latest', () => {
        expect(DaySummaryInput.safeParse({ date: 'latest' }).success).toBe(true);
        expect(DaySummaryInput.safeParse({ date: '2026-11-30' }).success).toBe(true);
        expect(DaySummaryInput.safeParse({ date: 'вчера' }).success).toBe(false);
        expect(DaySummaryInput.safeParse({}).success).toBe(false);
    });

    it('search_changes: required period, q 2..200, limit 1..50', () => {
        const base = { from: '2026-11-01', to: '2026-11-30' };
        expect(SearchChangesInput.safeParse(base).success).toBe(true);
        expect(
            SearchChangesInput.safeParse({
                ...base,
                tags: ['изменён текст'],
                substantive: true,
                section: '/media',
                q: 'цен',
                limit: 50,
                cursor: 'abc',
            }).success,
        ).toBe(true);
        expect(SearchChangesInput.safeParse({ from: '2026-11-01' }).success).toBe(false);
        expect(SearchChangesInput.safeParse({ ...base, q: 'а' }).success).toBe(false);
        expect(SearchChangesInput.safeParse({ ...base, q: 'а'.repeat(201) }).success).toBe(false);
        expect(SearchChangesInput.safeParse({ ...base, limit: 51 }).success).toBe(false);
        expect(SearchChangesInput.safeParse({ ...base, limit: 0 }).success).toBe(false);
    });

    it('get_card and reliability need a date', () => {
        expect(GetCardInput.safeParse({ date: '2026-11-30', cardId: 'c1' }).success).toBe(true);
        expect(GetCardInput.safeParse({ date: '2026-11-30' }).success).toBe(false);
        expect(ReliabilityInput.safeParse({ date: '2026-11-30' }).success).toBe(true);
        expect(ReliabilityInput.safeParse({}).success).toBe(false);
    });

    it('pages: kind added|removed, limit 1..100, reason only for removed', () => {
        expect(PagesInput.safeParse({ date: '2026-11-30', kind: 'added' }).success).toBe(true);
        expect(
            PagesInput.safeParse({ date: '2026-11-30', kind: 'removed', reason: 'http_404' })
                .success,
        ).toBe(true);
        expect(
            PagesInput.safeParse({ date: '2026-11-30', kind: 'added', reason: 'http_404' }).success,
        ).toBe(false);
        expect(PagesInput.safeParse({ date: '2026-11-30', kind: 'other' }).success).toBe(false);
        expect(
            PagesInput.safeParse({ date: '2026-11-30', kind: 'added', limit: 101 }).success,
        ).toBe(false);
    });

    it('page_history: page and period required', () => {
        expect(
            PageHistoryInput.safeParse({ page: '/media', from: '2026-11-01', to: '2026-11-30' })
                .success,
        ).toBe(true);
        expect(PageHistoryInput.safeParse({ from: '2026-11-01', to: '2026-11-30' }).success).toBe(
            false,
        );
    });

    it.each([
        ['list_days', ListDaysInput, {}],
        ['day_summary', DaySummaryInput, { date: 'latest' }],
        ['search_changes', SearchChangesInput, { from: '2026-11-01', to: '2026-11-02' }],
        ['get_card', GetCardInput, { date: '2026-11-01', cardId: 'c' }],
        ['pages', PagesInput, { date: '2026-11-01', kind: 'added' }],
        ['page_history', PageHistoryInput, { page: '/a', from: '2026-11-01', to: '2026-11-02' }],
        ['reliability', ReliabilityInput, { date: '2026-11-01' }],
    ])('%s is strict: rejects userId and unknown keys', (_n, schema, valid) => {
        expect(schema.safeParse({ ...valid, userId: 'u-2' }).success).toBe(false);
        expect(schema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    });
});

describe('formatInputError', () => {
    it('returns invalid_input with a readable message', () => {
        const parsed = SearchChangesInput.safeParse({ from: '2026-11-01', to: 'x', limit: 99 });
        if (parsed.success) throw new Error('expected failure');
        const result = formatInputError(parsed.error);
        expect(result.status).toBe('invalid_input');
        expect(result.message).toContain('to');
        expect(result.message).toContain('limit');
    });
});

describe('JSON schemas for the model', () => {
    it('has no validation keywords that make langchain throw, and no userId', () => {
        for (const [name, schema] of Object.entries(SITE_MONITOR_TOOL_JSON_SCHEMAS)) {
            const text = JSON.stringify(schema);
            for (const keyword of [
                'additionalProperties',
                '"required"',
                '"minimum"',
                '"maximum"',
                '"maxLength"',
                '"minLength"',
                '"pattern"',
                '"enum"',
            ]) {
                expect(text, `${name} ${keyword}`).not.toContain(keyword);
            }
            expect(text, name).not.toContain('userId');
        }
        const search = JSON.stringify(SITE_MONITOR_TOOL_JSON_SCHEMAS.search_changes);
        expect(search).toContain('cursor');
        expect(search).toContain('substantive');
    });
});

describe('normalizeSitePage', () => {
    it.each([
        ['https://synergy.ru/media', '/media'],
        ['synergy.ru/media', '/media'],
        ['/media', '/media'],
        ['https://www.synergy.ru/media/', '/media'],
        ['https://synergy.ru', '/'],
    ])('accepts %s', (raw, expected) => {
        expect(normalizeSitePage(raw)).toBe(expected);
    });

    it.each(['https://example.com/media', 'example.com/media', 'ftp://synergy.ru/a', ''])(
        'rejects %s',
        (raw) => {
            expect(() => normalizeSitePage(raw)).toThrow();
        },
    );
});
