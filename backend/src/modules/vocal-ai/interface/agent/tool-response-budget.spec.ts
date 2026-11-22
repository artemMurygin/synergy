import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ToolResponseBudget } from './tool-response-budget';

const PARSED = z.looseObject({
    truncated: z.boolean().optional(),
    total: z.number().optional(),
    rows: z.array(z.unknown()).optional(),
    echo: z.unknown().optional(),
    hint: z.string().optional(),
});

describe('ToolResponseBudget', () => {
    it('ответ в пределах бюджета не меняется (кроме компактности и округления до 0,1)', () => {
        const out = ToolResponseBudget.fit({ rows: [{ a: 1.26, b: 'x' }], echo: { p: 'q' } }, 1000);
        expect(JSON.parse(out)).toEqual({ rows: [{ a: 1.3, b: 'x' }], echo: { p: 'q' } });
        expect(out).not.toContain(' ');
        expect(PARSED.parse(JSON.parse(out)).truncated).toBeUndefined();
    });

    it('слишком много строк агрегации: целые хвостовые строки отбрасываются, truncated/total/hint', () => {
        const rows = Array.from({ length: 3000 }, (_, i) => ({
            e: `emp${String(i)}`,
            v: i + 0.55,
        }));
        const out = ToolResponseBudget.fit({ rows, echo: { period: 'май' } }, 2000);
        expect(out.length).toBeLessThanOrEqual(2000);
        const parsed = PARSED.parse(JSON.parse(out));
        const parsedRows = parsed.rows ?? [];
        expect(parsed.truncated).toBe(true);
        expect(parsed.total).toBe(3000);
        expect(parsedRows.length).toBeGreaterThan(0);
        expect(parsedRows.length).toBeLessThan(3000);
        expect(parsedRows[0]).toEqual({ e: 'emp0', v: 0.6 });
        expect(parsed.echo).toEqual({ period: 'май' });
        expect(parsed.hint).toMatch(/период|фильтр/i);
        expect(parsed.hint).not.toMatch(/увелич/i);
    });

    it('длина результата никогда не превышает maxChars, даже при крошечном бюджете', () => {
        const rows = Array.from({ length: 50 }, (_, i) => ({ i, t: 'текст'.repeat(20) }));
        for (const max of [10, 60, 150, 500]) {
            expect(
                ToolResponseBudget.fit({ rows, echo: { a: 'b'.repeat(100) } }, max).length,
            ).toBeLessThanOrEqual(max);
        }
    });

    it('вложенные реплики get_call усекаются, карточка и разделы остаются', () => {
        const lines = Array.from({ length: 400 }, (_, i) => ({
            i,
            t: `реплика номер ${String(i)} ${'x'.repeat(60)}`,
        }));
        const out = ToolResponseBudget.fit(
            {
                found: true,
                callId: 7,
                sections: { main: { project: 'p' } },
                transcript: { lines },
            },
            12000,
        );
        expect(out.length).toBeLessThanOrEqual(12000);
        const parsed = z
            .looseObject({
                truncated: z.boolean(),
                hint: z.string(),
                sections: z.looseObject({ main: z.unknown() }),
                transcript: z.looseObject({ lines: z.array(z.unknown()), total: z.number() }),
            })
            .parse(JSON.parse(out));
        expect(parsed.transcript.total).toBe(400);
        expect(parsed.transcript.lines.length).toBeGreaterThan(0);
        expect(parsed.transcript.lines.length).toBeLessThan(400);
        expect(parsed.sections.main).toEqual({ project: 'p' });
    });
});
