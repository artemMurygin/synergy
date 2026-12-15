import { PresentationLayoutError } from '../errors';
import { GridArea } from './grid-area';
import type { SlideElement } from './slide-element';

export const SLIDE_TEMPLATES = [
    'title',
    'content',
    'table',
    'image',
    'section',
    'two-columns',
    'comparison',
    'metrics',
    'chart',
] as const;

export type SlideTemplate = (typeof SLIDE_TEMPLATES)[number];

type Kind = SlideElement['kind'];

const area = (col: number, row: number, colSpan: number, rowSpan: number): GridArea =>
    GridArea.of({ col, row, colSpan, rowSpan });

const isBody = (kind: Kind): boolean => kind === 'text' || kind === 'list';

function expects(template: SlideTemplate, what: string): never {
    throw new PresentationLayoutError(`шаблон ${template} ожидает ${what}`);
}

function kinds(elements: readonly SlideElement[]): Kind[] {
    return elements.map((e) => e.kind);
}

function layoutTemplate(template: SlideTemplate, elements: readonly SlideElement[]): GridArea[] {
    const k = kinds(elements);
    switch (template) {
        case 'title':
            if (k[0] !== 'heading' || k.length > 2 || (k.length === 2 && k[1] !== 'text')) {
                expects(template, 'заголовок и необязательный подзаголовок (text)');
            }
            return [area(1, 3, 12, 2), area(1, 5, 12, 1)].slice(0, k.length);
        case 'section':
            if (k[0] !== 'heading' || k.length > 2 || (k.length === 2 && k[1] !== 'text')) {
                expects(template, 'заголовок раздела и необязательный текст');
            }
            return [area(1, 3, 12, 1), area(1, 4, 12, 2)].slice(0, k.length);
        case 'content':
            if (k.length !== 2 || k[0] !== 'heading' || !isBody(k[1] ?? 'heading')) {
                expects(template, 'заголовок и один элемент text или list');
            }
            return [area(1, 1, 12, 1), area(1, 2, 12, 5)];
        case 'table':
            if (k.length !== 2 || k[0] !== 'heading' || k[1] !== 'table')
                expects(template, 'заголовок и таблицу');
            return [area(1, 1, 12, 1), area(1, 2, 12, 5)];
        case 'image':
            if (k.length !== 2 || k[0] !== 'heading' || k[1] !== 'image')
                expects(template, 'заголовок и изображение');
            return [area(1, 1, 12, 1), area(1, 2, 12, 5)];
        case 'chart':
            if (k.length !== 2 || k[0] !== 'heading' || k[1] !== 'chart')
                expects(template, 'заголовок и диаграмму');
            return [area(1, 1, 12, 1), area(1, 2, 12, 5)];
        case 'two-columns':
            if (
                k.length !== 3 ||
                k[0] !== 'heading' ||
                !isBody(k[1] ?? 'heading') ||
                !isBody(k[2] ?? 'heading')
            ) {
                expects(template, 'заголовок и два элемента text или list');
            }
            return [area(1, 1, 12, 1), area(1, 2, 6, 5), area(7, 2, 6, 5)];
        case 'comparison':
            if (
                k.length !== 5 ||
                k[0] !== 'heading' ||
                k[1] !== 'heading' ||
                !isBody(k[2] ?? 'heading') ||
                k[3] !== 'heading' ||
                !isBody(k[4] ?? 'heading')
            ) {
                expects(
                    template,
                    'заголовок, затем подзаголовок и текст (text или list) для каждой из двух колонок',
                );
            }
            return [
                area(1, 1, 12, 1),
                area(1, 2, 6, 1),
                area(1, 3, 6, 4),
                area(7, 2, 6, 1),
                area(7, 3, 6, 4),
            ];
        case 'metrics': {
            const count = k.length - 1;
            if (
                k[0] !== 'heading' ||
                count < 2 ||
                count > 4 ||
                k.slice(1).some((x) => x !== 'metric')
            ) {
                expects(template, 'заголовок и от 2 до 4 показателей (metric)');
            }
            const span = 12 / count;
            const cells = Array.from({ length: count }, (_, i) => area(1 + i * span, 3, span, 2));
            return [area(1, 1, 12, 1), ...cells];
        }
    }
}

export const SlideTemplate = {
    /** Области сетки для элементов шаблона в порядке элементов; области, заданные агентом, не учитываются. */
    layout(template: SlideTemplate, elements: readonly SlideElement[]): GridArea[] {
        return layoutTemplate(template, elements);
    },
};
