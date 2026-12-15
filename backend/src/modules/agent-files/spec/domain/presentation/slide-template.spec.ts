import { describe, expect, it } from 'vitest';
import { PresentationLayoutError } from '../../../domain/errors';
import { type GridArea } from '../../../domain/presentation/grid-area';
import { SlideElement, type SlideElementInput } from '../../../domain/presentation/slide-element';
import { SLIDE_TEMPLATES, SlideTemplate } from '../../../domain/presentation/slide-template';

const heading: SlideElementInput = { kind: 'heading', text: 'H' };
const text: SlideElementInput = { kind: 'text', paragraphs: ['t'] };
const list: SlideElementInput = { kind: 'list', items: ['i'] };
const table: SlideElementInput = { kind: 'table', header: ['a'], rows: [['1']] };
const image: SlideElementInput = { kind: 'image', fileName: 'a.png' };
const chart: SlideElementInput = {
    kind: 'chart',
    type: 'bar',
    categories: ['a'],
    series: [{ name: 's', values: [1] }],
};
const metric: SlideElementInput = { kind: 'metric', value: '1', label: 'l' };

function layout(template: SlideTemplate, inputs: SlideElementInput[]): GridArea[] {
    return SlideTemplate.layout(
        template,
        inputs.map((i) => SlideElement.of(i)),
    );
}

function assertDisjoint(areas: GridArea[]): void {
    areas.forEach((a, i) => {
        areas.slice(i + 1).forEach((b) => {
            expect(a.intersects(b)).toBe(false);
        });
    });
}

const valid: Record<SlideTemplate, SlideElementInput[][]> = {
    title: [[heading], [heading, text]],
    content: [
        [heading, text],
        [heading, list],
    ],
    table: [[heading, table]],
    image: [[heading, image]],
    section: [[heading], [heading, text]],
    'two-columns': [[heading, text, list]],
    comparison: [[heading, heading, text, heading, list]],
    metrics: [
        [heading, metric, metric],
        [heading, metric, metric, metric],
        [heading, metric, metric, metric, metric],
    ],
    chart: [[heading, chart]],
};

describe('SlideTemplate.layout', () => {
    it('знает все девять шаблонов', () => {
        expect([...SLIDE_TEMPLATES].sort()).toEqual(Object.keys(valid).sort());
    });
    for (const [name, variants] of Object.entries(valid)) {
        it.each(variants.map((v, i) => [i, v] as const))(
            `${name}: состав %i, области без пересечений`,
            (_i, v) => {
                const template = SLIDE_TEMPLATES.find((t) => t === name);
                if (!template) throw new Error('шаблон не найден');
                const areas = layout(template, v);
                expect(areas).toHaveLength(v.length);
                assertDisjoint(areas);
            },
        );
    }

    it('сравнение: две колонки', () => {
        const [, s1, b1, s2, b2] = layout('comparison', [heading, heading, text, heading, list]);
        expect(s1.col).toBe(1);
        expect(b1.col).toBe(1);
        expect(s2.col).toBe(7);
        expect(b2.col).toBe(7);
    });

    it.each([
        ['table', [heading, text], /шаблон table ожидает/],
        ['title', [text], /шаблон title ожидает/],
        ['metrics', [heading, metric], /шаблон metrics ожидает.*2.*4/],
        ['metrics', [heading, metric, metric, metric, metric, metric], /шаблон metrics ожидает/],
        ['chart', [heading], /шаблон chart ожидает/],
        ['two-columns', [heading, text], /шаблон two-columns ожидает/],
        ['content', [], /шаблон content ожидает/],
    ] as const)('%s с неподходящим составом отклоняется', (name, inputs, re) => {
        const run = (): GridArea[] => layout(name, [...inputs]);
        expect(run).toThrow(PresentationLayoutError);
        expect(run).toThrow(re);
    });
});
