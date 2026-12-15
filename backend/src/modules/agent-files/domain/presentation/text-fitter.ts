import type { TextMeasurePort } from '../ports/text-measure.port';
import type { Box } from './grid-area';
import type { FontSizeRange } from './presentation-theme';

/** Межстрочный интервал относительно размера шрифта. */
const LINE_SPACING = 1.2;
/** Запас от размеров области: метрики и рендер расходятся, текст впритык не оставляем. */
const RESERVE = 0.95;
/** Внутренние поля ячейки таблицы в дюймах. */
const CELL_PADDING_X = 0.05;
const CELL_PADDING_Y = 0.03;
/** Минимальный вес столбца таблицы в символах: пустой столбец не схлопывается. */
const MIN_COLUMN_WEIGHT = 3;
const POINTS_PER_INCH = 72;

export type FitResult = { readonly fontSizePt: number } | { readonly overflow: true };
export type TableFitResult =
    | { readonly fontSizePt: number; readonly columnWidths: readonly number[] }
    | { readonly overflow: true };

export interface FitInput {
    readonly paragraphs: readonly string[];
    readonly box: Box;
    readonly range: FontSizeRange;
    readonly bold?: boolean;
}

export interface FitTableInput {
    readonly header: readonly string[];
    readonly rows: readonly (readonly string[])[];
    readonly box: Box;
    readonly range: FontSizeRange;
}

/**
 * Подгонка текста под область: перенос по словам, высота по межстрочному 1,2, размер шрифта
 * перебирается от максимума диапазона до минимума с шагом 1 pt. Ширина и высота области берутся
 * с запасом 5%.
 */
export class TextFitter {
    constructor(private readonly measure: TextMeasurePort) {}

    fit(input: FitInput): FitResult {
        const maxWidth = input.box.w * RESERVE;
        const maxHeight = input.box.h * RESERVE;
        const bold = input.bold ?? false;
        for (const size of sizes(input.range)) {
            const lines = input.paragraphs.reduce(
                (sum, p) => sum + this.countLines(p, size, maxWidth, bold),
                0,
            );
            if (lines * lineHeight(size) <= maxHeight) return { fontSizePt: size };
        }
        return { overflow: true };
    }

    /** Общий размер шрифта для всей таблицы; ширины столбцов пропорциональны длине содержимого. */
    fitTable(input: FitTableInput): TableFitResult {
        const all = [input.header, ...input.rows];
        const columns = input.header.length;
        const weights = Array.from({ length: columns }, (_, c) =>
            Math.max(MIN_COLUMN_WEIGHT, ...all.map((row) => (row[c] ?? '').length)),
        );
        const total = weights.reduce((a, b) => a + b, 0);
        const columnWidths = weights.map((w) => (input.box.w * w) / total);
        const maxHeight = input.box.h * RESERVE;
        for (const size of sizes(input.range)) {
            let height = 0;
            for (const [r, row] of all.entries()) {
                let rowLines = 1;
                for (const [c, width] of columnWidths.entries()) {
                    const textWidth = (width - 2 * CELL_PADDING_X) * RESERVE;
                    rowLines = Math.max(
                        rowLines,
                        this.countLines(row[c] ?? '', size, textWidth, r === 0),
                    );
                }
                height += rowLines * lineHeight(size) + 2 * CELL_PADDING_Y;
            }
            if (height <= maxHeight) return { fontSizePt: size, columnWidths };
        }
        return { overflow: true };
    }

    private countLines(paragraph: string, size: number, maxWidth: number, bold: boolean): number {
        const words = paragraph.split(/\s+/).filter((w) => w.length > 0);
        if (words.length === 0) return 1;
        const width = (text: string): number => this.measure.width(text, size, bold);
        let lines = 1;
        let current = '';
        for (const word of words) {
            const candidate = current === '' ? word : `${current} ${word}`;
            if (width(candidate) <= maxWidth) {
                current = candidate;
                continue;
            }
            if (current !== '') {
                lines += 1;
                current = '';
            }
            if (width(word) <= maxWidth) {
                current = word;
                continue;
            }
            // Слово длиннее строки: переносим по символам.
            for (const char of word) {
                if (current !== '' && width(current + char) > maxWidth) {
                    lines += 1;
                    current = char;
                } else {
                    current += char;
                }
            }
        }
        return lines;
    }
}

function lineHeight(sizePt: number): number {
    return (sizePt / POINTS_PER_INCH) * LINE_SPACING;
}

function sizes(range: FontSizeRange): number[] {
    const result: number[] = [];
    for (let size = range.maxPt; size >= range.minPt; size -= 1) result.push(size);
    return result;
}
