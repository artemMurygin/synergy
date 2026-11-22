import { describe, expect, it } from 'vitest';
import { ToolResponseBudget } from './tool-response-budget';

describe('ToolResponseBudget', () => {
  it('ответ в пределах бюджета не меняется (кроме компактности и округления до 0,1)', () => {
    const out = ToolResponseBudget.fit({ rows: [{ a: 1.26, b: 'x' }], echo: { p: 'q' } }, 1000);
    expect(JSON.parse(out)).toEqual({ rows: [{ a: 1.3, b: 'x' }], echo: { p: 'q' } });
    expect(out).not.toContain(' ');
    expect(JSON.parse(out).truncated).toBeUndefined();
  });

  it('слишком много строк агрегации: целые хвостовые строки отбрасываются, truncated/total/hint', () => {
    const rows = Array.from({ length: 3000 }, (_, i) => ({ e: `emp${i}`, v: i + 0.55 }));
    const out = ToolResponseBudget.fit({ rows, echo: { period: 'май' } }, 2000);
    expect(out.length).toBeLessThanOrEqual(2000);
    const parsed = JSON.parse(out);
    expect(parsed.truncated).toBe(true);
    expect(parsed.total).toBe(3000);
    expect(parsed.rows.length).toBeGreaterThan(0);
    expect(parsed.rows.length).toBeLessThan(3000);
    expect(parsed.rows[0]).toEqual({ e: 'emp0', v: 0.6 });
    expect(parsed.echo).toEqual({ period: 'май' });
    expect(parsed.hint).toMatch(/период|фильтр/i);
    expect(parsed.hint).not.toMatch(/увелич/i);
  });

  it('длина результата никогда не превышает maxChars, даже при крошечном бюджете', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ i, t: 'текст'.repeat(20) }));
    for (const max of [10, 60, 150, 500]) {
      expect(ToolResponseBudget.fit({ rows, echo: { a: 'b'.repeat(100) } }, max).length).toBeLessThanOrEqual(max);
    }
  });
});
