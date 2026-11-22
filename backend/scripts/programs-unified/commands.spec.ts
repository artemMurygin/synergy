import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LoadedBook } from './book-loader';
import type { ChunkInput } from './extract-input';
import {
    addFieldsCommand,
    coverageCommand,
    extractInputCommand,
    fixCommand,
    headerCommand,
    mergeCommand,
    mergeDeferredCommand,
    mergeSupplementCommand,
    provenanceDesignCommand,
    reconcileCommand,
    serviceColumnsCommand,
    validateCommand,
    type CommandDeps,
    type SummaryGateway,
} from './commands';
import { ORG_NAMES, PROGRAM_LEVELS } from './design-match';
import { HEADER_OFFSET, type Header } from './header';
import type { CellLink, CellWrite, GridCell, SheetGrid } from './sheet-merge';
import { SUMMARY, type FieldInfo } from './summary-table';
import { columnIndex, type BookData } from './types';

// ---------- фикстуры ----------

function row(cells: Record<string, string>): string[] {
    const result: string[] = [];
    for (const [column, value] of Object.entries(cells)) result[columnIndex(column)] = value;
    return Array.from(result, (c) => c ?? '');
}

const FACULTY = 'ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол';
const spoRows: string[][] = [];
spoRows[3] = row({ B: 'Господдержка', C: 'Специальность', D: 'Квалификация', H: 'ПКО Очная форма', V: 'МБ' });
spoRows[4] = row({ B: 'Господдержка', C: 'Специальность', D: 'Квалификация', H: '9 кл.', V: 'МБ' });
spoRows[27] = row({ B: FACULTY, C: FACULTY, D: FACULTY, E: FACULTY });
spoRows[28] = row({ B: '+', C: 'Дизайн 54.02.01', D: 'Дизайнер', H: '290 000/ 255 000 2 г 10 мес', V: 'МБ СПО' });
spoRows[29] = row({ C: 'Архитектура 07.02.01', D: 'Архитектор', H: '310 000/ 275 000 3 г 10 мес', V: 'МБ СПО' });

const book: BookData = {
    id: 'ЦП',
    sheets: [
        { name: 'СПО', hidden: false, rows: Array.from(spoRows, (r) => r ?? []) },
        {
            name: 'МБ СПО',
            hidden: false,
            rows: [row({ C: 'Специальность', E: 'О программе' }), row({ C: 'Дизайн', E: 'Текст о дизайне' }), row({ C: 'Архитектура', E: 'Про архитектуру' })],
        },
    ],
};

const loaded: LoadedBook = {
    book,
    meta: [],
    links: [
        { sheet: 'СПО', column: 'V', row: 29, targetSheet: 'МБ СПО', targetRow: 2 },
        { sheet: 'СПО', column: 'V', row: 30, targetSheet: 'МБ СПО', targetRow: 3 },
    ],
    hyperlinks: [{ sheet: 'СПО', cell: 'V30', location: "'МБ СПО'!3:3", url: 'https://docs.google.com/spreadsheets/d/B/edit#gid=5&range=3:3' }],
};

const IDS = [
    'program.id',
    'org.name',
    'program.level',
    'program.specialty',
    'program.direction',
    'program.profile',
    'program.direction_code',
    'program.qualification',
    'offer.price',
    'content.about',
    'content.mb_ref',
    'service.batch',
    'service.review_status',
];
const TYPES: Record<string, string> = { 'offer.price': 'деньги, ₽', 'org.name': 'справочник', 'program.level': 'справочник' };

const toGrid = (rows: string[][]): SheetGrid => ({ rows: rows.map((r) => r.map((value) => ({ value }))) });

function programsGrid(withService = true): SheetGrid {
    const ids = withService ? IDS : IDS.slice(0, -2);
    const groups = ['Паспорт', '', '', '', '', '', '', '', 'Цены', 'Описание (МБ)', '', 'Служебные', ''].slice(0, ids.length);
    const titles = ids.map((id) => id.split('.').at(-1) ?? id);
    const design = ['ПРГ-0001', 'Синергия', 'СПО', 'Дизайн', '', '', '54.02.01', 'Дизайнер', '300 000', 'текст МБ', 'МБ СПО!2', 'design-expert', 'проверено экспертом'];
    // строка 1 — подпись схемы B, шапка 2–5, данные с 6-й
    const entity = ids.map((id) => (id === 'program.id' ? 'programs.id' : ''));
    return toGrid([entity, groups, ids.map(() => ''), titles, ids, withService ? design : design.slice(0, -2)]);
}

const dictionaryGrid = (): SheetGrid =>
    toGrid([
        ['ID поля', 'Колонка (новый лист)'],
        ...IDS.map((id, i) => [id, String.fromCharCode(65 + i), '', '', '', '', '', `смысл ${id}`, TYPES[id] ?? 'текст', '', '', '', id === 'offer.price' ? 'ЦП: СПО!H, БАК/СПЦ!J' : '']),
    ]);

/** Таблица в памяти: записи применяются, чтобы сверка видела результат слияния. */
class FakeSummary implements SummaryGateway {
    writes = 0;
    constructor(public grids: Record<string, GridCell[][]>) {}

    static of(grids: Record<string, SheetGrid>): FakeSummary {
        return new FakeSummary(Object.fromEntries(Object.entries(grids).map(([k, g]) => [k, g.rows.map((r) => [...r])])));
    }

    async readGrid(sheet: string): Promise<SheetGrid> {
        return { rows: (this.grids[sheet] ?? []).map((r) => [...r]) };
    }

    private set(sheet: string, r: number, c: number, cell: GridCell): void {
        const rows = (this.grids[sheet] ??= []);
        while (rows.length <= r) rows.push([]);
        while (rows[r].length <= c) rows[r].push({ value: '' });
        rows[r][c] = cell;
    }

    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly CellLink[] = []): Promise<void> {
        this.writes++;
        rows.forEach((cells, r) =>
            cells.forEach((value, c) => {
                const link = links.find((l) => l.row === r && l.column === c);
                this.set(sheet, startRow - 1 + r, c, link ? { value, hyperlink: link.url } : { value });
            }),
        );
    }

    async writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void> {
        this.writes++;
        rows.forEach((cells, r) => cells.forEach((value, c) => this.set(sheet, startRow - 1 + r, startColumn + c, { value })));
    }

    async writeCells(sheet: string, cells: readonly CellWrite[]): Promise<void> {
        this.writes++;
        for (const c of cells) this.set(sheet, c.row - 1, c.column, c.hyperlink ? { value: c.value, hyperlink: c.hyperlink } : { value: c.value });
    }

    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        this.writes++;
        for (const r of this.grids[sheet] ?? []) if (r.length > index) r.splice(index, 0, ...Array.from({ length: count }, () => ({ value: '' })));
    }

    async writeHeader(sheet: string, header: Header): Promise<void> {
        this.writes++;
        header.rows.forEach((cells, r) => cells.forEach((value, c) => this.set(sheet, HEADER_OFFSET + r, c, { value })));
    }
}

let dir: string;
let summary: FakeSummary;
let deps: CommandDeps;

beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'pu-batches-'));
    summary = FakeSummary.of({
        'Программы (новая шапка)': programsGrid(),
        'Словарь полей': dictionaryGrid(),
        Происхождение: toGrid([['ID программы', 'ID поля', 'Значение', 'Источник', 'Способ', 'Примечание', 'Пачка']]),
    });
    deps = { batchesDir: dir, summary, loadBook: async () => loaded, log: () => undefined };
});

afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
});

const read = async <T>(file: string): Promise<T> => JSON.parse(await readFile(join(dir, '01-spo', file), 'utf8')) as T;
const write = (file: string, data: unknown): Promise<void> => writeFile(join(dir, '01-spo', file), JSON.stringify(data));
const cell = (sheet: string, r: number, id: string): string => {
    const rows = summary.grids[sheet];
    return rows[r - 1]?.[rows[SUMMARY.headerIdRow - 1].findIndex((c) => c.value === id)]?.value ?? '';
};

async function preparedBatch(): Promise<void> {
    await headerCommand(deps, { batch: '01-spo' });
    await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 15 });
    await write('chunk-01.output.json', {
        chunk: 1,
        programs: [
            { manifestId: 'ЦП!СПО!R29', values: [{ fieldId: 'offer.price', value: '290 000', source: 'ЦП!СПО!H29', method: 'разобрано' }] },
            {
                manifestId: 'ЦП!СПО!R30',
                values: [
                    { fieldId: 'program.specialty', value: 'Архитектура', source: 'ЦП!СПО!C30', method: 'разобрано' },
                    { fieldId: 'program.qualification', value: 'Архитектор', source: 'ЦП!СПО!D30', method: 'скопировано' },
                    { fieldId: 'offer.price', value: '310 000', source: 'ЦП!СПО!H30', method: 'разобрано' },
                    { fieldId: 'content.about', value: 'Про архитектуру', source: 'ЦП!МБ СПО!E3', method: 'по ссылке' },
                    {
                        fieldId: 'content.mb_ref',
                        value: 'МБ СПО',
                        source: 'ЦП!СПО!V30',
                        method: 'скопировано',
                        hyperlink: 'https://docs.google.com/spreadsheets/d/B/edit#gid=5&range=3:3',
                    },
                    { fieldId: 'program.direction_code', value: '99.99.99', source: 'ЦП!СПО!C30', method: 'скопировано' },
                ],
            },
        ],
    });
}

// ---------- тесты ----------

describe('header', () => {
    it('выгружает строку ID шапки (5) и словарь в fields.json', async () => {
        const result = await headerCommand(deps, { batch: '01-spo' });
        const fields = await read<FieldInfo[]>('fields.json');
        expect(result.fields).toBe(IDS.length);
        expect(fields.find((f) => f.id === 'offer.price')).toMatchObject({ column: 'I', kind: 'number', meaning: 'смысл offer.price', group: 'Цены' });
        expect(result.dictionary).toEqual({ 'org.name': [...ORG_NAMES], 'program.level': [...PROGRAM_LEVELS] });
        expect(await read('dictionary-values.json')).toMatchObject({ combinations: [{ org: 'Синергия', level: 'СПО', sheet: 'СПО', programs: ['ПРГ-0001'] }] });
    });
});

describe('extract-input', () => {
    it('пишет манифест, сопоставление дизайна и чанки входа', async () => {
        const result = await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 1 });
        expect(result).toMatchObject({ chunks: 2, programs: 2, existing: { 'ЦП!СПО!R29': 'ПРГ-0001' } });
        const first = await read<ChunkInput>('chunk-01.input.json');
        expect(first.programs[0]).toMatchObject({ manifestId: 'ЦП!СПО!R29', existingProgramId: 'ПРГ-0001', facultyHeader: { ref: 'ЦП!СПО!B28' } });
        expect(first.programs[0].cells).toContainEqual({ ref: 'ЦП!СПО!H29', column: 'H', header: 'ПКО Очная форма / 9 кл.', value: '290 000/ 255 000 2 г 10 мес' });
    });

    it('при меньшем числе чанков удаляет старые входы', async () => {
        await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 1 });
        await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 15 });
        await expect(read('chunk-02.input.json')).rejects.toThrow();
    });
});

describe('validate', () => {
    it('пишет chunk-NN.validated.json с прошедшими значениями и отказами', async () => {
        await preparedBatch();
        const result = await validateCommand(deps, { batch: '01-spo' });
        expect(result).toMatchObject({ chunks: 1, validated: 1, missingOutputs: [], passed: 6, rejected: 1 });
        const validated = await read<{ rejected: { fieldId: string; code: string }[] }>('chunk-01.validated.json');
        expect(validated.rejected).toEqual([expect.objectContaining({ fieldId: 'program.direction_code', code: 'text-not-in-cell' })]);
    });

    it('сообщает о чанках без ответа агента', async () => {
        await headerCommand(deps, { batch: '01-spo' });
        await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 15 });
        expect((await validateCommand(deps, { batch: '01-spo' })).missingOutputs).toEqual([1]);
    });
});

describe('merge', () => {
    it('--dry-run ничего не пишет и показывает план; на пустом выводе план пустой', async () => {
        await headerCommand(deps, { batch: '01-spo' });
        await extractInputCommand(deps, { book: 'cp', sheet: 'СПО', batch: '01-spo', chunk: 15 });
        const empty = await mergeCommand(deps, { batch: '01-spo', dryRun: true });
        expect(empty).toMatchObject({ programs: [], missingValidated: [1], plan: { newRows: 0, originRows: 0 } });

        await preparedBatch();
        await validateCommand(deps, { batch: '01-spo' });
        const plan = await mergeCommand(deps, { batch: '01-spo', dryRun: true });
        expect(summary.writes).toBe(0);
        expect(plan.assigned).toEqual([
            { manifestId: 'ЦП!СПО!R29', programId: 'ПРГ-0001', existing: true },
            { manifestId: 'ЦП!СПО!R30', programId: 'ПРГ-0002', existing: false },
        ]);
        expect(plan.plan).toEqual({ appendRowsAt: 7, newRows: 1, originRows: 6 });
        expect(plan.result.divergent).toBe(1);
    });

    it('дописывает новые программы со следующим ПРГ, пачкой и статусом «черновик»; дубль слияния запрещён', async () => {
        await preparedBatch();
        await validateCommand(deps, { batch: '01-spo' });
        await mergeCommand(deps, { batch: '01-spo', dryRun: false });
        const sheet = 'Программы (новая шапка)';
        expect(cell(sheet, 7, 'program.id')).toBe('ПРГ-0002');
        expect(cell(sheet, 7, 'offer.price')).toBe('310 000');
        expect(cell(sheet, 7, 'service.batch')).toBe('01-spo');
        expect(cell(sheet, 7, 'service.review_status')).toBe('черновик');
        expect(cell(sheet, 6, 'offer.price')).toBe('300 000');
        const origin = summary.grids['Происхождение'].map((r) => r.map((c) => c.value));
        expect(origin).toContainEqual(['ПРГ-0001', 'offer.price', '290 000', 'ЦП!СПО!H29', 'разобрано', 'расходится с таблицей', '01-spo']);
        expect(await readFile(join(dir, '01-spo', 'origin.csv'), 'utf8')).toContain('ПРГ-0002,offer.price,310 000,ЦП!СПО!H30,разобрано,,01-spo');
        await expect(mergeCommand(deps, { batch: '01-spo', dryRun: false })).rejects.toThrow(/уже слита/);
    });

    it('исключает значения с подтверждённой ошибкой проверки и поля без колонки', async () => {
        await preparedBatch();
        await write('chunk-01.new-fields.proposed.json', [{ id: 'offer.new', group: 'Цены', title: 'Новое' }]);
        const output = await read<{ programs: { values: object[] }[] }>('chunk-01.output.json');
        output.programs[1].values.push({ fieldId: 'offer.new', value: '275 000', source: 'ЦП!СПО!H30', method: 'разобрано' });
        await write('chunk-01.output.json', output);
        await validateCommand(deps, { batch: '01-spo' });
        await write('chunk-01.review.json', { findings: [{ manifestId: 'ЦП!СПО!R30', fieldId: 'offer.price', verdict: 'ошибка', comment: 'цена ПВО' }] });
        await write('review.json', [{ manifestId: 'ЦП!СПО!R30', fieldId: 'content.about', verdict: 'ок' }]);
        const plan = await mergeCommand(deps, { batch: '01-spo', dryRun: true });
        expect(plan.excludedByReview).toEqual([{ manifestId: 'ЦП!СПО!R30', fieldId: 'offer.price', comment: 'цена ПВО' }]);
        expect(plan.skippedUnknownField).toEqual([{ manifestId: 'ЦП!СПО!R30', fieldId: 'offer.new' }]);
    });
});

describe('reconcile и coverage', () => {
    it('после слияния сверка без расхождений, покрытие с нулевым расхождением', async () => {
        await preparedBatch();
        await validateCommand(deps, { batch: '01-spo' });
        await mergeCommand(deps, { batch: '01-spo', dryRun: false });
        const reconciled = await reconcileCommand(deps, { batch: '01-spo' });
        expect(reconciled).toMatchObject({ ok: true, mismatches: [], expectedHyperlinks: 1, actualHyperlinks: 1 });
        const coverage = await coverageCommand(deps, { batch: '01-spo' });
        expect(coverage.discrepancy).toBe(0);
        expect(coverage.transferred).toEqual([
            { manifestId: 'ЦП!СПО!R29', programId: 'ПРГ-0001' },
            { manifestId: 'ЦП!СПО!R30', programId: 'ПРГ-0002' },
        ]);
        expect(await readFile(join(dir, '01-spo', 'coverage.md'), 'utf8')).toContain('**Расхождение: 0**');
    });

    it('покрытие считает не разобранные агентом строки', async () => {
        await preparedBatch();
        await write('chunk-01.output.json', { chunk: 1, programs: [{ manifestId: 'ЦП!СПО!R29', dropReason: 'дубль' }] });
        await validateCommand(deps, { batch: '01-spo' });
        const coverage = await coverageCommand(deps, { batch: '01-spo' });
        expect(coverage.dropped).toEqual([{ manifestId: 'ЦП!СПО!R29', reason: 'дубль' }]);
        expect(coverage.discrepancy).toBe(1);
    });
});

describe('add-fields', () => {
    it('вставляет утверждённое поле в конец группы, дописывает словарь и сдвигает буквы колонок', async () => {
        await headerCommand(deps, { batch: '01-spo' });
        await write('new-fields.approved.json', [
            { id: 'offer.price_next', group: 'Цены', subgroup: '', title: 'Цена след. лет', meaning: 'Цена со 2-го года', type: 'деньги, ₽', source: 'ЦП: СПО!H', example: '255 000' },
        ]);
        const result = await addFieldsCommand(deps, { batch: '01-spo', dryRun: false });
        expect(result.added).toEqual([{ id: 'offer.price_next', column: 'J' }]);
        const ids = summary.grids['Программы (новая шапка)'][4].map((c) => c.value);
        expect(ids.slice(8, 11)).toEqual(['offer.price', 'offer.price_next', 'content.about']);
        // строка-подпись схемы B не перезаписана шапкой, у новой колонки подпись пустая
        const entity = summary.grids['Программы (новая шапка)'][SUMMARY.entityRow - 1].map((c) => c.value);
        expect(entity[0]).toBe('programs.id');
        expect(entity[9] ?? '').toBe('');
        const dict = summary.grids['Словарь полей'].map((r) => r.map((c) => c.value));
        expect(dict.find((r) => r[0] === 'content.about')?.[1]).toBe('K');
        expect(dict.at(-1)?.slice(0, 2)).toEqual(['offer.price_next', 'J']);
    });
});

describe('add-fields: продолжение прерванного запуска', () => {
    const approved = [
        { id: 'offer.price_next', group: 'Цены', subgroup: '', title: 'Цена след. лет', meaning: 'Цена со 2-го года', type: 'деньги, ₽', source: 'ЦП: СПО!H', example: '255 000' },
    ];

    it('колонки уже вставлены, шапка не записана: колонки повторно не вставляются, данные строк 6+ не трогаются', async () => {
        await headerCommand(deps, { batch: '01-spo' });
        await write('new-fields.approved.json', approved);
        await summary.insertColumns('Программы (новая шапка)', 9, 1); // прошлый запуск упал после insertDimension
        summary.writes = 0;
        const result = await addFieldsCommand(deps, { batch: '01-spo', dryRun: false });
        expect(result.reused).toEqual(['J']);
        expect(result.writes.map((w) => w.op)).not.toContain('insertColumns');
        const rows = summary.grids['Программы (новая шапка)'];
        expect(rows[4].map((c) => c.value).slice(8, 11)).toEqual(['offer.price', 'offer.price_next', 'content.about']);
        expect(rows[5].map((c) => c.value).slice(8, 11)).toEqual(['300 000', '', 'текст МБ']);
        const dict = summary.grids['Словарь полей'].map((r) => r.map((c) => c.value));
        expect(dict.find((r) => r[0] === 'content.about')?.[1]).toBe('K');
        expect(dict.at(-1)?.slice(0, 2)).toEqual(['offer.price_next', 'J']);
    });

    it('пустая колонка не там, где встало бы поле, — запись остановлена', async () => {
        await headerCommand(deps, { batch: '01-spo' });
        await write('new-fields.approved.json', approved);
        await summary.insertColumns('Программы (новая шапка)', 2, 1);
        summary.writes = 0;
        await expect(addFieldsCommand(deps, { batch: '01-spo', dryRun: false })).rejects.toThrow(/не совпадают с планом/);
        expect(summary.writes).toBe(0);
    });
});

describe('merge --deferred', () => {
    async function mergedWithDeferred(): Promise<void> {
        await preparedBatch();
        await write('chunk-01.new-fields.proposed.json', [{ id: 'offer.new', group: 'Цены', title: 'Новое' }, { id: 'offer.rejected', group: 'Цены', title: 'Отклонено' }]);
        const output = await read<{ programs: { values: object[] }[] }>('chunk-01.output.json');
        output.programs[0].values.push({ fieldId: 'offer.new', value: '255 000', source: 'ЦП!СПО!H29', method: 'разобрано' });
        output.programs[1].values.push({ fieldId: 'offer.new', value: '275 000', source: 'ЦП!СПО!H30', method: 'разобрано' });
        output.programs[1].values.push({ fieldId: 'offer.rejected', value: 'Архитектор', source: 'ЦП!СПО!D30', method: 'скопировано' });
        await write('chunk-01.output.json', output);
        await validateCommand(deps, { batch: '01-spo' });
        await mergeCommand(deps, { batch: '01-spo', dryRun: false });
        await write('new-fields.approved.json', [{ id: 'offer.new', group: 'Цены', subgroup: '', title: 'Новое', meaning: '', type: 'деньги, ₽', source: '', example: '' }]);
        await addFieldsCommand(deps, { batch: '01-spo', dryRun: false });
    }

    it('--dry-run ничего не пишет; без него пишет только пустые ячейки строк пачки по ID программы и «Происхождение»', async () => {
        await mergedWithDeferred();
        const sheet = 'Программы (новая шапка)';
        // строку пачки сдвинули: поиск по ID, не по номеру строки
        summary.grids[sheet].splice(5, 0, [{ value: '' }]);
        const writesBefore = summary.writes;
        const plan = await mergeDeferredCommand(deps, { batch: '01-spo', dryRun: true });
        expect(summary.writes).toBe(writesBefore);
        expect(plan.deferred).toBe(3);
        expect(plan.written.map((w) => [w.programId, w.fieldId, w.cell])).toEqual([['ПРГ-0002', 'offer.new', 'J8']]);
        expect(plan.existingProgram.map((e) => e.programId)).toEqual(['ПРГ-0001']);
        expect(plan.noColumnByField).toEqual({ 'offer.rejected': 1 });

        const originBefore = summary.grids['Происхождение'].length;
        const report = await mergeDeferredCommand(deps, { batch: '01-spo', dryRun: false });
        expect(report.originRows).toBe(2);
        expect(cell(sheet, 8, 'offer.new')).toBe('275 000');
        expect(cell(sheet, 6, 'offer.new')).toBe(''); // строка дизайна (D7) не трогается
        const origin = summary.grids['Происхождение'].map((r) => r.map((c) => c.value));
        expect(origin.length).toBe(originBefore + 2);
        expect(origin).toContainEqual(['ПРГ-0002', 'offer.new', '275 000', 'ЦП!СПО!H30', 'разобрано', '', '01-spo']);
        expect(origin).toContainEqual(['ПРГ-0001', 'offer.new', '255 000', 'ЦП!СПО!H29', 'разобрано', 'расходится с таблицей', '01-spo']);
        const reconciled = await reconcileCommand(deps, { batch: '01-spo' });
        expect(reconciled.ok).toBe(true);

        // повторный запуск ничего не дублирует
        const again = await mergeDeferredCommand(deps, { batch: '01-spo', dryRun: false });
        expect(again.written).toEqual([]);
        expect(again.alreadyWritten).toHaveLength(1);
        expect(again.originRows).toBe(0);
    });

    it('занятая ячейка не перезаписывается', async () => {
        await mergedWithDeferred();
        const sheet = 'Программы (новая шапка)';
        const column = summary.grids[sheet][4].findIndex((c) => c.value === 'offer.new');
        summary.grids[sheet][6][column] = { value: 'правка эксперта' };
        const report = await mergeDeferredCommand(deps, { batch: '01-spo', dryRun: false });
        expect(report.written).toEqual([]);
        expect(report.nonEmpty).toMatchObject([{ programId: 'ПРГ-0002', actual: 'правка эксперта' }]);
        expect(cell(sheet, 7, 'offer.new')).toBe('правка эксперта');
    });

    it('без merge.json — ошибка', async () => {
        await preparedBatch();
        await expect(mergeDeferredCommand(deps, { batch: '01-spo', dryRun: true })).rejects.toThrow(/не слита/);
    });
});

describe('fix (точечные правки по проверке)', () => {
    const SHEET = 'Программы (новая шапка)';
    const NOTE = 'исправление по проверке выборки 01-spo';
    const fixFile = async (name: string, fixes: object[]): Promise<string> => {
        const file = join(dir, name);
        await writeFile(file, JSON.stringify({ fixes }));
        return file;
    };
    async function merged(): Promise<void> {
        await preparedBatch();
        await validateCommand(deps, { batch: '01-spo' });
        await mergeCommand(deps, { batch: '01-spo', dryRun: false });
    }
    const fixes = [
        { programId: 'ПРГ-0002', fieldId: 'content.about', value: 'Исправлено', expect: 'Про архитектуру', source: 'ЦП!МБ СПО!F3', method: 'по ссылке', note: NOTE },
        { programId: 'ПРГ-0002', fieldId: 'program.profile', value: 'Профиль', source: 'ЦП!СПО!C30', method: 'разобрано', note: NOTE },
        { programId: 'ПРГ-0001', fieldId: 'program.profile', value: 'Дизайн-профиль', source: 'ЦП!СПО!C29', method: 'разобрано', note: NOTE },
        { programId: 'ПРГ-0001', fieldId: 'program.qualification', value: 'Другое', source: 'ЦП!СПО!D29', method: 'скопировано', note: NOTE },
        { programId: 'ПРГ-0009', fieldId: 'program.profile', value: 'x', source: 's', method: 'скопировано', note: NOTE },
    ];

    it('--dry-run не пишет; запись с expect перезаписывает, без expect — только пустые; «Происхождение»; reconcile учитывает правки; повтор не дублирует', async () => {
        await merged();
        const file = await fixFile('fixes.json', fixes);
        const writesBefore = summary.writes;
        const plan = await fixCommand(deps, { batch: '01-spo', file, dryRun: true });
        expect(summary.writes).toBe(writesBefore);
        expect(plan.written.map((w) => [w.programId, w.fieldId, w.cell])).toEqual([
            ['ПРГ-0002', 'content.about', 'J7'],
            ['ПРГ-0002', 'program.profile', 'F7'],
            ['ПРГ-0001', 'program.profile', 'F6'],
        ]);
        expect(plan.nonEmpty).toMatchObject([{ programId: 'ПРГ-0001', fieldId: 'program.qualification', actual: 'Дизайнер' }]);
        expect(plan.notFound).toMatchObject([{ programId: 'ПРГ-0009' }]);
        expect(await read<{ label: string }>('fix-fixes.plan.json')).toMatchObject({ label: 'fixes' });

        const report = await fixCommand(deps, { batch: '01-spo', file, dryRun: false });
        expect(report.originRows).toBe(3);
        expect(cell(SHEET, 7, 'content.about')).toBe('Исправлено');
        expect(cell(SHEET, 6, 'program.profile')).toBe('Дизайн-профиль');
        expect(cell(SHEET, 6, 'program.qualification')).toBe('Дизайнер');
        const origin = summary.grids['Происхождение'].map((r) => r.map((c) => c.value));
        expect(origin).toContainEqual(['ПРГ-0002', 'content.about', 'Исправлено', 'ЦП!МБ СПО!F3', 'по ссылке', NOTE, '01-spo']);
        expect((await reconcileCommand(deps, { batch: '01-spo' })).ok).toBe(true);

        // правка программы дизайна сверяется: ручное изменение ячейки видно
        summary.grids[SHEET][5][summary.grids[SHEET][4].findIndex((c) => c.value === 'program.profile')] = { value: 'сбито' };
        expect((await reconcileCommand(deps, { batch: '01-spo' })).mismatches).toMatchObject([{ programId: 'ПРГ-0001', fieldId: 'program.profile' }]);
        summary.grids[SHEET][5][summary.grids[SHEET][4].findIndex((c) => c.value === 'program.profile')] = { value: 'Дизайн-профиль' };

        const again = await fixCommand(deps, { batch: '01-spo', file, dryRun: false });
        expect(again.written).toEqual([]);
        expect(again.alreadyWritten).toHaveLength(3);
        expect(again.originRows).toBe(0);
    });

    it('старое значение не совпало с expect: в плане — unexpected, без --dry-run — ошибка и ни одной записи', async () => {
        await merged();
        const file = await fixFile('bad.json', [fixes[1], { ...fixes[0], expect: 'не то' }]);
        const plan = await fixCommand(deps, { batch: '01-spo', file, dryRun: true });
        expect(plan.unexpected).toMatchObject([{ fieldId: 'content.about', actual: 'Про архитектуру' }]);
        const writesBefore = summary.writes;
        await expect(fixCommand(deps, { batch: '01-spo', file, dryRun: false })).rejects.toThrow(/не совпали/);
        expect(summary.writes).toBe(writesBefore);
    });

    it('пустое значение с expect очищает ячейку (прочерк = пусто), «Происхождение» и reconcile учитывают пустое', async () => {
        await merged();
        const clear = { programId: 'ПРГ-0001', fieldId: 'program.qualification', value: '', expect: 'Дизайнер', source: 'ЦП!СПО!D29', method: 'разобрано', note: 'прочерк = пусто по решению пользователя' };
        const file = await fixFile('fixes-dash-empty.json', [clear]);
        const report = await fixCommand(deps, { batch: '01-spo', file, dryRun: false });
        expect(report.written).toMatchObject([{ programId: 'ПРГ-0001', fieldId: 'program.qualification', actual: 'Дизайнер', value: '' }]);
        expect(cell(SHEET, 6, 'program.qualification')).toBe('');
        expect(summary.grids['Происхождение'].map((r) => r.map((c) => c.value))).toContainEqual(['ПРГ-0001', 'program.qualification', '', 'ЦП!СПО!D29', 'разобрано', clear.note, '01-spo']);
        expect((await reconcileCommand(deps, { batch: '01-spo' })).ok).toBe(true);
        expect((await fixCommand(deps, { batch: '01-spo', file, dryRun: false })).alreadyWritten).toHaveLength(1);
    });

    it('файл правок без обязательных полей или с повтором — ошибка', async () => {
        await merged();
        await expect(fixCommand(deps, { batch: '01-spo', file: await fixFile('a.json', [{ programId: 'ПРГ-0002' }]), dryRun: true })).rejects.toThrow(/fieldId/);
        await expect(fixCommand(deps, { batch: '01-spo', file: await fixFile('b.json', [fixes[1], fixes[1]]), dryRun: true })).rejects.toThrow(/дважды/);
    });
});

describe('validate|merge --supplement (дозаполнение «Вуза» и «Уровня»)', () => {
    const SHEET = 'Программы (новая шапка)';
    const FIELDS = ['org.name', 'program.level'];
    const derived = (fieldId: string, value: string): object => ({ fieldId, value, source: 'ЦП!СПО!B28', method: 'выведено', note: 'по листу-источнику ЦП!СПО (факультет «ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол»)' });

    async function mergedWithSupplement(level = 'СПО'): Promise<void> {
        await preparedBatch();
        await validateCommand(deps, { batch: '01-spo' });
        await mergeCommand(deps, { batch: '01-spo', dryRun: false });
        await write('chunk-01.supplement.output.json', {
            chunk: 1,
            programs: [
                { manifestId: 'ЦП!СПО!R29', values: [derived('org.name', 'Синергия')] },
                {
                    manifestId: 'ЦП!СПО!R30',
                    values: [derived('org.name', 'Синергия'), derived('program.level', level), { fieldId: 'offer.price', value: '310 000', source: 'ЦП!СПО!H30', method: 'разобрано' }],
                },
            ],
        });
    }

    it('validate --supplement: только дозаполняемые поля новых программ и значения словаря эксперта', async () => {
        await mergedWithSupplement('Колледж'); // старое написание уровня — вне справочника
        const result = await validateCommand(deps, { batch: '01-spo', supplement: { fields: FIELDS } });
        expect(result).toMatchObject({ validated: 1, missingOutputs: [], passed: 1, rejected: 3, missingPrograms: [], fields: FIELDS });
        const validated = await read<{ rejected: { manifestId: string; fieldId: string; code: string }[] }>('chunk-01.supplement.validated.json');
        expect(validated.rejected.map((r) => [r.manifestId, r.fieldId, r.code])).toEqual([
            ['ЦП!СПО!R30', 'program.level', 'not-in-dictionary'],
            ['ЦП!СПО!R29', 'org.name', 'existing-program'],
            ['ЦП!СПО!R30', 'offer.price', 'not-supplement-field'],
        ]);
        // основной validated не тронут
        expect((await read<{ summary: { passed: number } }>('chunk-01.validated.json')).summary.passed).toBe(6);
        await expect(validateCommand(deps, { batch: '01-spo', supplement: { fields: ['org.unknown'] } })).rejects.toThrow(/нет в fields.json/);
    });

    it('merge --supplement: --dry-run не пишет; запись только в пустые ячейки новых программ, «Происхождение», сверка; повтор не дублирует', async () => {
        await mergedWithSupplement();
        await validateCommand(deps, { batch: '01-spo', supplement: { fields: FIELDS } });
        const writesBefore = summary.writes;
        const plan = await mergeSupplementCommand(deps, { batch: '01-spo', dryRun: true });
        expect(summary.writes).toBe(writesBefore);
        expect(plan.written.map((w) => [w.programId, w.fieldId, w.cell])).toEqual([
            ['ПРГ-0002', 'org.name', 'B7'],
            ['ПРГ-0002', 'program.level', 'C7'],
        ]);
        expect(plan.existingProgram).toEqual([]);

        const originBefore = summary.grids['Происхождение'].length;
        const report = await mergeSupplementCommand(deps, { batch: '01-spo', dryRun: false });
        expect(report.originRows).toBe(2);
        expect(cell(SHEET, 7, 'org.name')).toBe('Синергия');
        expect(cell(SHEET, 7, 'program.level')).toBe('СПО');
        expect(cell(SHEET, 6, 'org.name')).toBe('Синергия'); // строка дизайна как была
        const origin = summary.grids['Происхождение'].map((r) => r.map((c) => c.value));
        expect(origin.length).toBe(originBefore + 2);
        expect(origin).toContainEqual(['ПРГ-0002', 'program.level', 'СПО', 'ЦП!СПО!B28', 'выведено', 'по листу-источнику ЦП!СПО (факультет «ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол»)', '01-spo']);
        expect((await reconcileCommand(deps, { batch: '01-spo' })).ok).toBe(true);

        const again = await mergeSupplementCommand(deps, { batch: '01-spo', dryRun: false });
        expect(again.written).toEqual([]);
        expect(again.alreadyWritten).toHaveLength(2);
        expect(again.originRows).toBe(0);
    });

    it('merge --supplement: занятая ячейка не перезаписывается; без validate --supplement — ошибка', async () => {
        await mergedWithSupplement();
        await expect(mergeSupplementCommand(deps, { batch: '01-spo', dryRun: true })).rejects.toThrow(/validate --supplement/);
        await validateCommand(deps, { batch: '01-spo', supplement: { fields: FIELDS } });
        const column = summary.grids[SHEET][4].findIndex((c) => c.value === 'program.level');
        summary.grids[SHEET][6][column] = { value: 'Бак' };
        const report = await mergeSupplementCommand(deps, { batch: '01-spo', dryRun: false });
        expect(report.nonEmpty).toMatchObject([{ programId: 'ПРГ-0002', fieldId: 'program.level', actual: 'Бак', value: 'СПО' }]);
        expect(cell(SHEET, 7, 'program.level')).toBe('Бак');
        expect(report.written.map((w) => w.fieldId)).toEqual(['org.name']);
    });
});

describe('service-columns (3.2)', () => {
    it('добавляет «Пачка» и «Статус проверки» в конец и ставит строкам дизайна design-expert', async () => {
        summary = FakeSummary.of({ 'Программы (новая шапка)': programsGrid(false), 'Словарь полей': toGrid([['ID поля']]) });
        deps = { ...deps, summary };
        const plan = await serviceColumnsCommand(deps, { dryRun: true });
        expect(summary.writes).toBe(0);
        expect(plan.added).toEqual([
            { id: 'service.batch', column: 'L' },
            { id: 'service.review_status', column: 'M' },
        ]);
        const result = await serviceColumnsCommand(deps, { dryRun: false });
        expect(result.designRows).toBe(1);
        const sheet = 'Программы (новая шапка)';
        expect(summary.grids[sheet][1][11].value).toBe('Служебные');
        expect(summary.grids[sheet][3].slice(11, 13).map((c) => c.value)).toEqual(['Пачка', 'Статус проверки']);
        expect(cell(sheet, 6, 'service.batch')).toBe('design-expert');
        expect(cell(sheet, 6, 'service.review_status')).toBe('проверено экспертом');
        expect(summary.grids['Словарь полей'].map((r) => r[0]?.value)).toEqual(['ID поля', 'service.batch', 'service.review_status']);
        const again = await serviceColumnsCommand(deps, { dryRun: false });
        expect(again).toMatchObject({ added: [], designRows: 0 });
    });
});

describe('provenance-design (пачка 0)', () => {
    it('--dry-run считает подтверждённые / расходящиеся / без источника и не пишет', async () => {
        const report = await provenanceDesignCommand(deps, { batch: '00-design', dryRun: true });
        expect(summary.writes).toBe(0);
        expect(report.matches.matches).toEqual([expect.objectContaining({ programId: 'ПРГ-0001', row: 29 })]);
        const of = (fieldId: string) => report.entries.find((e) => e.fieldId === fieldId);
        expect(of('program.qualification')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!D29' });
        expect(of('offer.price')).toMatchObject({ status: 'расходится', source: 'ЦП!СПО!H29' });
        expect(of('org.name')).toMatchObject({ status: 'не найдено' });
        expect(of('content.about')).toBeUndefined();
    });

    it('с записью дописывает «Происхождение» один раз', async () => {
        const report = await provenanceDesignCommand(deps, { batch: '00-design', dryRun: false });
        expect(summary.grids['Происхождение']).toHaveLength(1 + report.originRows);
        await expect(provenanceDesignCommand(deps, { batch: '00-design', dryRun: false })).rejects.toThrow(/уже есть строки/);
    });
});
