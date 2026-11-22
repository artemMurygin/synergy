import type { SourceCell, SourceGrid } from '../../src/modules/price-policy-rag/domain/catalog-source';
import { CatalogSourcePort } from '../../src/modules/price-policy-rag/domain/ports/catalog-source.port';
import {
    COURSES_SHEET_NAME,
    PROGRAMS_SHEET_NAME,
    QUALIFICATION_SHEET_NAME,
} from '../../src/modules/price-policy-rag/application/sheet-specs';
import type { GridCell, SheetGrid } from '../programs-unified/sheet-merge';

/** Чтение листа книги; реализация — `GoogleSheetsGateway`. */
export interface GridReader {
    readGrid(sheet: string): Promise<SheetGrid>;
}

export interface SheetCatalogGateways {
    /** Сводная таблица: «Программы (новая шапка)», «Курсы и ДПО (новая шапка)». */
    readonly summary: GridReader;
    /** Книга с листом «МБ квалификация». */
    readonly qualification: GridReader;
}

const DEMO_ACCESS_HEADER = 'демо-доступ';

function toSourceCell(cell: GridCell): SourceCell {
    if (cell.links !== undefined && cell.links.length > 0) {
        return { value: cell.value, links: cell.links };
    }
    return {
        value: cell.value,
        links: cell.hyperlink ? [{ text: cell.value, url: cell.hyperlink }] : [],
    };
}

function headerKey(raw: string): string {
    return (raw.split(/\r?\n/)[0] ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Адаптер листов Google к `CatalogSourcePort`; «Демо-доступ» режется здесь, до парсера. */
export class SheetCatalogSource extends CatalogSourcePort {
    constructor(private readonly gateways: SheetCatalogGateways) {
        super();
    }

    async readPrograms(): Promise<SourceGrid> {
        return this.read(this.gateways.summary, PROGRAMS_SHEET_NAME);
    }

    async readCourses(): Promise<SourceGrid> {
        return this.read(this.gateways.summary, COURSES_SHEET_NAME);
    }

    async readQualificationProjects(): Promise<SourceGrid> {
        const grid = await this.gateways.qualification.readGrid(QUALIFICATION_SHEET_NAME);
        const header = grid.rows[0] ?? [];
        const skip = new Set(
            header.flatMap((cell, index) => (headerKey(cell.value) === DEMO_ACCESS_HEADER ? [index] : [])),
        );
        return {
            rows: grid.rows.map((row) => row.filter((_, index) => !skip.has(index)).map(toSourceCell)),
        };
    }

    private async read(reader: GridReader, sheet: string): Promise<SourceGrid> {
        const grid = await reader.readGrid(sheet);
        return { rows: grid.rows.map((row) => row.map(toSourceCell)) };
    }
}
