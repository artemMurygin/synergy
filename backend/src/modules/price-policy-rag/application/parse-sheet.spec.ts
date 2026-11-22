import { describe, expect, it } from 'vitest';

import type { SourceCell, SourceGrid } from '../domain/catalog-source';
import { MissingColumnsError } from '../domain/errors';
import coursesGridJson from './fixtures/courses.grid.json';
import programsGridJson from './fixtures/programs.grid.json';
import qualificationGridJson from './fixtures/qualification.grid.json';
import { parseQualificationSheet, parseSheet } from './parse-sheet';
import { COURSES_SHEET, PROGRAMS_SHEET } from './sheet-specs';

const programsGrid: SourceGrid = programsGridJson;
const coursesGrid: SourceGrid = coursesGridJson;
const qualificationGrid: SourceGrid = qualificationGridJson;

function cell(value: string): SourceCell {
    return { value, links: [] };
}

function swapColumns(grid: SourceGrid, left: number, right: number): SourceGrid {
    return {
        rows: grid.rows.map((row) => {
            const copy = [...row];
            copy[left] = row[right];
            copy[right] = row[left];
            return copy;
        }),
    };
}

function columnOf(grid: SourceGrid, fieldId: string): number {
    const index = (grid.rows[4] ?? []).findIndex((item) => item.value === fieldId);
    expect(index).toBeGreaterThanOrEqual(0);
    return index;
}

function snapshot(records: ReturnType<typeof parseSheet>['records']): unknown[] {
    return records.map((record) => ({
        sourceId: record.sourceId,
        cells: [...record.cells.entries()].sort(([a], [b]) => a.localeCompare(b)),
        labels: [...record.labels.entries()].sort(([a], [b]) => a.localeCompare(b)),
    }));
}

describe('parseSheet', () => {
    it('читает ID из строки 5, подпись из строки 4, данные с 6-й строки', () => {
        const { records } = parseSheet(programsGrid, PROGRAMS_SHEET);
        expect(records.length).toBe(programsGrid.rows.length - 5);
        const first = records[0];
        expect(first.sourceId).toBe('ПРГ-0007');
        expect(first.cells.get('org.name')?.value).toBe('Синергия');
        expect(first.cells.get('program.level')?.value).toBe('БАК');
        expect(first.labels.get('org.name')).toBe('Вуз');
    });

    it('сохраняет ссылки ячейки', () => {
        const grid: SourceGrid = {
            rows: [
                [],
                [],
                [],
                [cell('Название')],
                [cell('product.id'), cell('product.name')],
                [cell('КРС-1'), { value: 'Курс', links: [{ text: 'Курс', url: 'https://a.b' }] }],
            ],
        };
        const spec = { ...COURSES_SHEET, required: ['product.name'], known: ['product.name'] };
        const { records } = parseSheet(grid, spec);
        expect(records[0]?.cells.get('product.name')?.links).toEqual([
            { text: 'Курс', url: 'https://a.b' },
        ]);
    });

    it('пропускает строки с пустым ID и считает их', () => {
        const rows = [...programsGrid.rows];
        const idColumn = columnOf(programsGrid, 'program.id');
        const template = rows[5] ?? [];
        const blank = template.map((item, index) => (index === idColumn ? cell('  ') : item));
        const result = parseSheet({ rows: [...rows, blank, blank] }, PROGRAMS_SHEET);
        expect(result.records.length).toBe(rows.length - 5);
        expect(result.skippedRows).toBe(2);
    });

    it('перестановка колонок не меняет результат', () => {
        const base = parseSheet(programsGrid, PROGRAMS_SHEET);
        const swapped = parseSheet(
            swapColumns(
                programsGrid,
                columnOf(programsGrid, 'program.level'),
                columnOf(programsGrid, 'org.name'),
            ),
            PROGRAMS_SHEET,
        );
        expect(snapshot(swapped.records)).toEqual(snapshot(base.records));
    });

    it('нет обязательного ID курса: MissingColumnsError с листом и ID', () => {
        const column = columnOf(coursesGrid, 'product.name');
        const rows = coursesGrid.rows.map((row, index) =>
            index === 4 ? row.map((item, i) => (i === column ? cell('') : item)) : row,
        );
        let caught: unknown;
        try {
            parseSheet({ rows }, COURSES_SHEET);
        } catch (error: unknown) {
            caught = error;
        }
        expect(caught).toBeInstanceOf(MissingColumnsError);
        if (caught instanceof MissingColumnsError) {
            expect(caught.sheet).toBe(COURSES_SHEET.sheet);
            expect(caught.columns).toEqual(['product.name']);
            expect(caught.message).toContain('product.name');
        }
    });

    it('переименован переносимый ID program.material.up: MissingColumnsError (D4)', () => {
        const column = columnOf(programsGrid, 'program.material.up');
        const rows = programsGrid.rows.map((row, index) =>
            index === 4
                ? row.map((item, i) => (i === column ? cell('program.material.curriculum') : item))
                : row,
        );
        expect(() => parseSheet({ rows }, PROGRAMS_SHEET)).toThrow(/program\.material\.up/);
    });

    it('неизвестные ID попадают в unknownColumns', () => {
        const rows = programsGrid.rows.map((row, index) =>
            index === 4 ? [...row, cell('program.new_field')] : row,
        );
        const result = parseSheet({ rows }, PROGRAMS_SHEET);
        expect(result.unknownColumns).toEqual(['program.new_field']);
        expect(parseSheet(programsGrid, PROGRAMS_SHEET).unknownColumns).toEqual([]);
        expect(parseSheet(coursesGrid, COURSES_SHEET).unknownColumns).toEqual([]);
    });
});

describe('parseQualificationSheet', () => {
    it('читает записи по нормализованным заголовкам', () => {
        const records = parseQualificationSheet(qualificationGrid);
        expect(records.length).toBe(8);
        expect(records[0]?.cells.get('название')?.value).toBe('Комьюнити-менеджмент');
        expect(records[0]?.cells.get('факультет')?.value).toBe('ФАКУЛЬТЕТ ПЕДАГОГИКИ');
        expect(records[0]?.cells.get('речевой модуль вход')?.value).toContain('Здравствуйте');
        expect(records[0]?.labels.get('речевой модуль вход')).toBe('Речевой модуль (вход)');
    });

    it('пропускает пустые строки', () => {
        const empty = (qualificationGrid.rows[0] ?? []).map(() => cell(' '));
        const records = parseQualificationSheet({
            rows: [...qualificationGrid.rows, empty, []],
        });
        expect(records.length).toBe(8);
    });

    it('не пропускает «Демо-доступ» в записи', () => {
        const records = parseQualificationSheet(qualificationGrid);
        const text = JSON.stringify(
            records.map((record) => ({
                cells: [...record.cells.entries()],
                labels: [...record.labels.entries()],
            })),
        );
        expect(text).not.toContain('Логин');
        expect(text).not.toContain('fake');
        expect(text).not.toContain('Демо');
    });

    it('нет колонки «Название»: MissingColumnsError', () => {
        const rows = qualificationGrid.rows.map((row, index) =>
            index === 0 ? row.map((item) => (item.value === 'Название' ? cell('Имя') : item)) : row,
        );
        expect(() => parseQualificationSheet({ rows })).toThrow(MissingColumnsError);
    });

    it('нет колонки «Бриф»: MissingColumnsError (D4: все нужные заголовки обязательны)', () => {
        const rows = qualificationGrid.rows.map((row, index) =>
            index === 0 ? row.map((item) => (item.value === 'Бриф' ? cell('Другое') : item)) : row,
        );
        expect(() => parseQualificationSheet({ rows })).toThrow(MissingColumnsError);
    });
});
