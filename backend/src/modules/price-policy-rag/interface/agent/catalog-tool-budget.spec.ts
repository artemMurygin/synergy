import { describe, expect, it } from 'vitest';
import { fitDetailsResponse, fitSearchResponse } from './catalog-tool-budget';

interface Out {
    truncated?: boolean;
    total?: number;
    shown?: number;
    hint?: string;
    not_found?: string[];
    results: Record<string, unknown>[];
    records: {
        source_id: string;
        sections: { overview: { title: string }; prices: unknown; about: string };
    }[];
}
const parse = (text: string): Out => JSON.parse(text) as Out;

const card = (i: number): Record<string, unknown> => ({
    kind: 'program',
    source_id: `ПРГ-${String(i).padStart(4, '0')}`,
    title: `Психология ${String(i)}`,
    subtitle: 'Бакалавриат · 37.03.01',
    organisation: 'МФЮА',
    formats: ['Дистанционная'],
    price: '100 000 ₽ в год, первый год',
    why: 'о программе '.repeat(10),
});

describe('fitSearchResponse', () => {
    it('укладывающийся ответ не меняется', () => {
        const payload = { results: [card(1), card(2)], total: 2 };
        const out = parse(fitSearchResponse(payload, 20_000));
        expect(out).toEqual(payload);
        expect(out.truncated).toBeUndefined();
    });

    it('карточки отбрасываются с конца с пометкой усечения', () => {
        const results = Array.from({ length: 20 }, (_, i) => card(i + 1));
        const text = fitSearchResponse({ results, total: 20, facets: {} }, 2000);
        expect(text.length).toBeLessThanOrEqual(2000);
        const out = parse(text);
        expect(out.truncated).toBe(true);
        expect(out.total).toBe(20);
        expect(out.results.length).toBeGreaterThan(0);
        expect(out.results.length).toBeLessThan(20);
        expect(out.results[0]).toEqual(results[0]);
        expect(out.shown).toBe(out.results.length);
        expect(typeof out.hint).toBe('string');
    });

    it('даже при крошечном бюджете возвращает валидный JSON в пределах бюджета', () => {
        const text = fitSearchResponse({ results: [card(1)], total: 1 }, 120);
        expect(text.length).toBeLessThanOrEqual(120);
        expect(() => parse(text)).not.toThrow();
    });
});

describe('fitDetailsResponse', () => {
    const record = (id: string, longLen: number): Record<string, unknown> => ({
        entity: 'program',
        source_id: id,
        sections: {
            overview: { source_id: id, title: 'Психология' },
            prices: [{ form: 'очная', price: 100000 }],
            about: 'а'.repeat(longLen),
            disciplines: 'д'.repeat(longLen),
        },
    });

    it('укладывающийся ответ не меняется', () => {
        const payload = { records: [record('ПРГ-0001', 50)], not_found: [] };
        expect(parse(fitDetailsResponse(payload, 20_000))).toEqual(payload);
    });

    it('длинные текстовые разделы обрезаются, overview и prices целы', () => {
        const payload = {
            records: [record('ПРГ-0001', 6000), record('ПРГ-0002', 6000)],
            not_found: [],
        };
        const text = fitDetailsResponse(payload, 3000);
        expect(text.length).toBeLessThanOrEqual(3000);
        const out = parse(text);
        expect(out.truncated).toBe(true);
        for (const rec of out.records) {
            expect(rec.sections.overview.title).toBe('Психология');
            expect(rec.sections.prices).toEqual([{ form: 'очная', price: 100000 }]);
            expect(rec.sections.about.length).toBeLessThan(6000);
            expect(rec.sections.about).toContain('усечено');
        }
        expect(out.records.map((r) => r.source_id)).toEqual(['ПРГ-0001', 'ПРГ-0002']);
    });

    it('not_found сохраняется после усечения', () => {
        const out = parse(
            fitDetailsResponse(
                { records: [record('ПРГ-0001', 6000)], not_found: ['ПРГ-9999'] },
                1500,
            ),
        );
        expect(out.not_found).toEqual(['ПРГ-9999']);
    });
});
