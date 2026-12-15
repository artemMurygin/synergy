import { PresentationLayoutError } from '../errors';

export const GRID_COLUMNS = 12;
export const GRID_ROWS = 6;

/** Геометрия слайда в дюймах: размер, поля и промежуток между ячейками сетки. */
export interface SlideGeometry {
    readonly width: number;
    readonly height: number;
    readonly margin: number;
    readonly gap: number;
}

export const DEFAULT_SLIDE_GEOMETRY: SlideGeometry = {
    width: 13.333,
    height: 7.5,
    margin: 0.5,
    gap: 0.15,
};

/** Прямоугольник на слайде в дюймах. */
export interface Box {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface GridAreaInput {
    readonly col: number;
    readonly row: number;
    readonly colSpan: number;
    readonly rowSpan: number;
}

/** Область сетки 12x6 (нумерация с 1): колонка и строка начала, число колонок и строк. */
export class GridArea {
    private constructor(
        readonly col: number,
        readonly row: number,
        readonly colSpan: number,
        readonly rowSpan: number,
    ) {
        Object.freeze(this);
    }

    static of(input: GridAreaInput): GridArea {
        const { col, row, colSpan, rowSpan } = input;
        for (const n of [col, row, colSpan, rowSpan]) {
            if (!Number.isInteger(n) || n < 1) {
                throw new PresentationLayoutError(
                    'область сетки: col, row, colSpan и rowSpan должны быть целыми числами от 1',
                );
            }
        }
        if (col + colSpan - 1 > GRID_COLUMNS || row + rowSpan - 1 > GRID_ROWS) {
            throw new PresentationLayoutError(
                `область выходит за сетку ${String(GRID_COLUMNS)}x${String(GRID_ROWS)} ` +
                    `(col ${String(col)}+${String(colSpan)}, row ${String(row)}+${String(rowSpan)})`,
            );
        }
        return new GridArea(col, row, colSpan, rowSpan);
    }

    intersects(other: GridArea): boolean {
        return (
            this.col < other.col + other.colSpan &&
            other.col < this.col + this.colSpan &&
            this.row < other.row + other.rowSpan &&
            other.row < this.row + this.rowSpan
        );
    }

    /** Прямоугольник области в дюймах: ячейки делят слайд за вычетом полей, между ними промежуток. */
    toBox(geometry: SlideGeometry): Box {
        const cellW =
            (geometry.width - 2 * geometry.margin - (GRID_COLUMNS - 1) * geometry.gap) /
            GRID_COLUMNS;
        const cellH =
            (geometry.height - 2 * geometry.margin - (GRID_ROWS - 1) * geometry.gap) / GRID_ROWS;
        return {
            x: geometry.margin + (this.col - 1) * (cellW + geometry.gap),
            y: geometry.margin + (this.row - 1) * (cellH + geometry.gap),
            w: this.colSpan * cellW + (this.colSpan - 1) * geometry.gap,
            h: this.rowSpan * cellH + (this.rowSpan - 1) * geometry.gap,
        };
    }
}
