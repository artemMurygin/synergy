import { describe, expect, it } from 'vitest';
import { reconcile } from './reconcile';
import type { BatchProgram, SheetGrid } from './sheet-merge';

const HEADER = ['program.id', 'name', 'link'];
const grid = (...data: { value: string; hyperlink?: string }[][]): SheetGrid => ({
    rows: [[], [], [], HEADER.map((value) => ({ value })), ...data],
});
const c = (value: string, hyperlink?: string) => ({ value, hyperlink });
const batch: BatchProgram[] = [
    {
        programId: 'ПРГ-1',
        values: [
            { fieldId: 'program.id', value: 'ПРГ-1', source: 's', method: 'скопировано' },
            { fieldId: 'name', value: 'Экономика', source: 's', method: 'скопировано' },
            { fieldId: 'link', value: 'МБ', source: 's', method: 'по ссылке', hyperlink: 'https://x/1' },
        ],
    },
];
const opts = { idFieldId: 'program.id', headerIdRow: 4 };

describe('reconcile (2.3)', () => {
    it('0 расхождений и совпадение гиперссылок', () => {
        const r = reconcile(grid([c('ПРГ-1'), c('Экономика'), c('МБ', 'https://x/1')]), batch, opts);
        expect(r.mismatches).toEqual([]);
        expect(r.expectedHyperlinks).toBe(1);
        expect(r.actualHyperlinks).toBe(1);
        expect(r.ok).toBe(true);
    });

    it('различие значения - расхождение с адресом ячейки', () => {
        const r = reconcile(grid([c('ПРГ-1'), c('Эконом.'), c('МБ', 'https://x/1')]), batch, opts);
        expect(r.mismatches).toEqual([
            { programId: 'ПРГ-1', fieldId: 'name', cell: 'B5', expected: 'Экономика', actual: 'Эконом.' },
        ]);
        expect(r.ok).toBe(false);
    });

    it('отсутствующая программа и потерянная гиперссылка', () => {
        expect(reconcile(grid(), batch, opts).missingPrograms).toEqual(['ПРГ-1']);
        const r = reconcile(grid([c('ПРГ-1'), c('Экономика'), c('МБ')]), batch, opts);
        expect(r.actualHyperlinks).toBe(0);
        expect(r.ok).toBe(false);
    });

    it('переводы строки \r\n нормализуются при сравнении', () => {
        const r = reconcile(grid([c('ПРГ-1'), c('Экономика'), c('МБ', 'https://x/1')]), [
            { programId: 'ПРГ-1', values: [{ fieldId: 'name', value: 'Экономика', source: '', method: '' }] },
        ], opts);
        expect(r.ok).toBe(true);
    });

    it('программы, пропущенные слиянием как существующие, не сверяются (D7)', () => {
        const r = reconcile(grid([c('ПРГ-1'), c('Старая'), c('МБ', 'https://x/1')]), batch, { ...opts, skipProgramIds: ['ПРГ-1'] });
        expect(r.mismatches).toEqual([]);
        expect(r.missingPrograms).toEqual([]);
        expect(r.ok).toBe(true);
    });
});
