import { describe, expect, it } from 'vitest';
import {
    COURSES_SHEET_NAME,
    PROGRAMS_SHEET_NAME,
    QUALIFICATION_SHEET_NAME,
} from '../../src/modules/price-policy-rag/application/sheet-specs';
import type { SheetGrid } from '../programs-unified/sheet-merge';
import { SheetCatalogSource, type GridReader } from './sheet-catalog-source';

function reader(grids: Record<string, SheetGrid>, calls: string[]): GridReader {
    return {
        readGrid: (sheet) => {
            calls.push(sheet);
            return Promise.resolve(grids[sheet] ?? { rows: [] });
        },
    };
}

const programsGrid: SheetGrid = {
    rows: [
        [
            { value: 'a', links: [{ text: 'a', url: 'https://one' }, { text: 'b', url: 'https://two' }] },
            { value: 'Сайт', hyperlink: 'https://site' },
            { value: 'текст' },
        ],
    ],
};

describe('SheetCatalogSource', () => {
    it('читает листы из нужных книг и переводит ячейки в SourceCell', async () => {
        const summaryCalls: string[] = [];
        const qualCalls: string[] = [];
        const source = new SheetCatalogSource({
            summary: reader({ [PROGRAMS_SHEET_NAME]: programsGrid }, summaryCalls),
            qualification: reader({}, qualCalls),
        });
        const grid = await source.readPrograms();
        expect(summaryCalls).toEqual([PROGRAMS_SHEET_NAME]);
        expect(grid.rows[0]).toEqual([
            { value: 'a', links: [{ text: 'a', url: 'https://one' }, { text: 'b', url: 'https://two' }] },
            { value: 'Сайт', links: [{ text: 'Сайт', url: 'https://site' }] },
            { value: 'текст', links: [] },
        ]);
        await source.readCourses();
        expect(summaryCalls).toEqual([PROGRAMS_SHEET_NAME, COURSES_SHEET_NAME]);
        expect(qualCalls).toEqual([]);
    });

    it('«МБ квалификация»: вырезает колонку «Демо-доступ» по заголовку, остальные не трогает', async () => {
        const calls: string[] = [];
        const source = new SheetCatalogSource({
            summary: reader({}, []),
            qualification: reader(
                {
                    [QUALIFICATION_SHEET_NAME]: {
                        rows: [
                            [{ value: 'Факультет' }, { value: 'Демо-доступ\n(логин)' }, { value: 'Название' }],
                            [{ value: 'ФИТ' }, { value: 'Логин: demo\nПароль: x' }, { value: 'Проект' }],
                        ],
                    },
                },
                calls,
            ),
        });
        const grid = await source.readQualificationProjects();
        expect(calls).toEqual([QUALIFICATION_SHEET_NAME]);
        expect(grid.rows.map((r) => r.map((c) => c.value))).toEqual([
            ['Факультет', 'Название'],
            ['ФИТ', 'Проект'],
        ]);
        expect(JSON.stringify(grid)).not.toContain('Пароль');
    });
});
