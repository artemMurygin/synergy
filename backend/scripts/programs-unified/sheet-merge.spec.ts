import { describe, expect, it } from 'vitest';
import {
    mergeBatch,
    revisionOf,
    RevisionConflictError,
    type BatchProgram,
    type SheetsGateway,
    type SheetGrid,
} from './sheet-merge';

const HEADER = ['program.id', 'name', 'price', 'service.batch', 'service.review_status'];
const grid = (...data: string[][]): SheetGrid => ({
    rows: [[], [], [], HEADER, ...data].map((r) => r.map((value) => ({ value }))),
});

class FakeGateway implements SheetsGateway {
    appended: { sheet: string; startRow: number; rows: string[][] }[] = [];
    constructor(
        public programs: SheetGrid,
        public origin: SheetGrid = { rows: [] },
        private readonly mutateAfterRead = false,
    ) {}
    private reads = 0;
    async readGrid(sheet: string): Promise<SheetGrid> {
        if (sheet === 'Происхождение') return this.origin;
        this.reads++;
        if (this.mutateAfterRead && this.reads === 2) return grid(...this.programs.rows.slice(4).map((r) => r.map((c) => c.value)), ['ПРГ-9', 'x', '', '', '']);
        return this.programs;
    }
    links: unknown[] = [];
    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly unknown[] = []): Promise<void> {
        this.links.push(...links);
        this.appended.push({ sheet, startRow, rows });
    }
}

const prog = (id: string, values: Record<string, string>): BatchProgram => ({
    programId: id,
    values: Object.entries(values).map(([fieldId, value]) => ({
        fieldId,
        value,
        source: `ЦП!МАП!A${id}`,
        method: 'скопировано',
    })),
});

describe('mergeBatch (D7, D8)', () => {
    const options = { programsSheet: 'Программы', originSheet: 'Происхождение', batch: '5-МТИ', idFieldId: 'program.id', headerIdRow: 4 };

    it('дописывает строки в конец с «Пачка» и «Статус проверки» = черновик, не трогая существующие', async () => {
        const gw = new FakeGateway(grid(['ПРГ-1', 'Старая', '100', '1', 'проверено экспертом']));
        const result = await mergeBatch(gw, [prog('ПРГ-2', { 'program.id': 'ПРГ-2', name: 'Новая', price: '290 000' })], options);
        const programsWrite = gw.appended.find((a) => a.sheet === 'Программы')!;
        expect(programsWrite.startRow).toBe(6);
        expect(programsWrite.rows).toEqual([['ПРГ-2', 'Новая', '290 000', '5-МТИ', 'черновик']]);
        expect(result.appendedPrograms).toBe(1);
        expect(gw.appended.filter((a) => a.sheet === 'Программы')).toHaveLength(1);
    });

    it('дописывает «Происхождение» одной строкой на значение', async () => {
        const gw = new FakeGateway(grid());
        await mergeBatch(gw, [prog('ПРГ-2', { 'program.id': 'ПРГ-2', price: '5' })], options);
        const origin = gw.appended.find((a) => a.sheet === 'Происхождение')!;
        expect(origin.rows).toContainEqual(['ПРГ-2', 'price', '5', 'ЦП!МАП!AПРГ-2', 'скопировано', '', '5-МТИ']);
        expect(origin.rows).toHaveLength(2);
    });

    it('существующую программу не перезаписывает; расхождение уходит в «Происхождение»', async () => {
        const gw = new FakeGateway(grid(['ПРГ-1', 'Старая', '100', '0', 'проверено экспертом']));
        const result = await mergeBatch(gw, [prog('ПРГ-1', { name: 'Новая', price: '100' })], options);
        expect(gw.appended.find((a) => a.sheet === 'Программы')).toBeUndefined();
        const origin = gw.appended.find((a) => a.sheet === 'Происхождение')!;
        const diff = origin.rows.find((r) => r[1] === 'name')!;
        expect(diff[5]).toBe('расходится с таблицей');
        expect(origin.rows.find((r) => r[1] === 'price')![5]).toBe('');
        expect(result.skippedExisting).toEqual(['ПРГ-1']);
        expect(result.divergent).toBe(1);
    });

    it('поле без колонки в шапке - ошибка, запись не выполняется', async () => {
        const gw = new FakeGateway(grid());
        await expect(mergeBatch(gw, [prog('ПРГ-2', { unknown: 'x' })], options)).rejects.toThrow(/unknown/);
        expect(gw.appended).toEqual([]);
    });

    it('ревизия листа изменилась между чтением и записью - ошибка, запись не выполняется', async () => {
        const gw = new FakeGateway(grid(['ПРГ-1', 'a', '1', '', '']), undefined, true);
        await expect(mergeBatch(gw, [prog('ПРГ-2', { 'program.id': 'ПРГ-2' })], options)).rejects.toBeInstanceOf(RevisionConflictError);
        expect(gw.appended).toEqual([]);
    });

    it('revisionOf зависит от содержимого', () => {
        expect(revisionOf(grid(['a']))).not.toBe(revisionOf(grid(['b'])));
        expect(revisionOf(grid(['a']))).toBe(revisionOf(grid(['a'])));
    });

    it('передаёт гиперссылки новых строк в gateway', async () => {
        const gw = new FakeGateway(grid());
        const program: BatchProgram = {
            programId: 'ПРГ-3',
            values: [{ fieldId: 'name', value: 'МБ', source: 'ЦП!МАП!A1', method: 'по ссылке', hyperlink: 'https://x#gid=1' }],
        };
        await mergeBatch(gw, [program], options);
        expect(gw.links).toEqual([{ row: 0, column: 1, text: 'МБ', url: 'https://x#gid=1' }]);
    });

    it('останавливает слияние при дубле programId в пачке', async () => {
        const gw = new FakeGateway(grid());
        await expect(mergeBatch(gw, [prog('ПРГ-5', { name: 'a' }), prog('ПРГ-5', { name: 'b' })], options)).rejects.toThrow(/Дубль ПРГ-5/);
        expect(gw.appended).toHaveLength(0);
    });
});
