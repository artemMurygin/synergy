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
    it('keeps numbers exact when compact is disabled', () => {
        const out = ToolResponseBudget.fit({ rows: [[0.033, 1.25]] }, 1000, undefined, {
            compact: false,
        });
        expect(JSON.parse(out)).toEqual({ rows: [[0.033, 1.25]] });
    });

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
                transcript: z.looseObject({ lines: z.array(z.unknown()), linesTotal: z.number() }),
            })
            .parse(JSON.parse(out));
        expect(parsed.transcript.linesTotal).toBe(400);
        expect(parsed.transcript.lines.length).toBeGreaterThan(0);
        expect(parsed.transcript.lines.length).toBeLessThan(400);
        expect(parsed.sections.main).toEqual({ project: 'p' });
    });

    it('описание фильтра не усекается: сначала режутся данные, а не echo', () => {
        const employees = Array.from({ length: 30 }, (_, i) => `Сотрудник ${String(i)}`);
        const calls = Array.from({ length: 20 }, (_, i) => ({
            id: i,
            summary: 'с'.repeat(1200),
        }));
        const out = ToolResponseBudget.fit({ calls, total: 20, echo: { employees } }, 12000);

        expect(out.length).toBeLessThanOrEqual(12000);
        const parsed = z
            .looseObject({
                calls: z.array(z.unknown()),
                echo: z.looseObject({ employees: z.array(z.string()) }),
            })
            .parse(JSON.parse(out));
        expect(parsed.echo.employees).toEqual(employees);
        expect(parsed.calls.length).toBeLessThan(20);
    });

    it('счётчик усечённого вложенного массива кладётся рядом, а не ключом total в объект', () => {
        const metrics = Array.from({ length: 120 }, (_, i) => ({ i, reason: 'р'.repeat(200) }));
        const out = ToolResponseBudget.fit(
            { found: true, sections: { main: { p: 1 }, metrics } },
            6000,
        );
        const parsed = z
            .looseObject({ sections: z.record(z.string(), z.unknown()) })
            .parse(JSON.parse(out));

        expect(parsed.sections).not.toHaveProperty('total');
        expect(parsed.sections.metricsTotal).toBe(120);
    });

    it('необязательный hint заменяет текст подсказки при усечении', () => {
        const rows = Array.from({ length: 3000 }, (_, i) => ({ i, t: 'текст' }));
        const out = ToolResponseBudget.fit({ rows }, 2000, 'Сузьте период до 31 дня.');
        expect(PARSED.parse(JSON.parse(out)).hint).toBe('Сузьте период до 31 дня.');
    });
});
