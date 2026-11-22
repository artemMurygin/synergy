/**
 * Второй прогон (change programs-unified-table-extras, D12–D14): раскладки листов 1б в манифесте и входах агентов,
 * целевые листы курсов и справочников (init-target, header --target, merge с префиксом ID), канон сроков 1б,
 * статусы реестра.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LoadedBook } from './book-loader';
import { parseArgs } from './cli';
import {
    addFieldsCommand,
    extractInputCommand,
    headerCommand,
    initTargetCommand,
    mergeCommand,
    reconcileCommand,
    sourceOf,
    validateCommand,
    type CommandDeps,
    type SummaryGateway,
} from './commands';
import { durationsIn, isCanonicalDuration, normalizeDuration } from './duration';
import { buildChunkInputs, type ChunkInput } from './extract-input';
import { HEADER_OFFSET, type Header } from './header';
import { buildManifest } from './manifest';
import { linkPriceToMb, mbRowsOf, TRUSTED_LINK_NOTE } from './price-mb-link';
import type { PlanEntry } from './registry-plan';
import { buildRegistryRows, statusOf, STATUSES, type SourceBook } from './registry';
import type { CellLink, CellWrite, GridCell, SheetGrid } from './sheet-merge';
import { CONTACT_HEADERS, EXTRA_SOURCES, PRICE_LINK_RULES, type SheetSource } from './sources';
import { fieldsOf, maxProgramNumber, programId, SUMMARY } from './summary-table';
import { recordId, resolveBatchTarget, TARGETS, targetOfRecordId } from './targets';
import { columnIndex, type BookData } from './types';

function row(cells: Record<string, string>): string[] {
    const result: string[] = [];
    for (const [column, value] of Object.entries(cells)) result[columnIndex(column)] = value;
    return Array.from(result, (c) => c ?? '');
}

const toGrid = (rows: string[][]): SheetGrid => ({ rows: rows.map((r) => r.map((value) => ({ value }))) });

// ---------- манифест: раскладки листов 1б ----------

describe('buildManifest: раскладки листов второго прогона', () => {
    it('раздел одной ячейкой в колонке названия (Академия) — заголовок, а не продукт', () => {
        const book: BookData = {
            id: 'Академия',
            sheets: [
                {
                    name: 'Все продукты',
                    hidden: false,
                    rows: [
                        row({ A: 'Инструкция' }),
                        row({ A: 'Программы', D: 'Стоимость на сайте', H: 'Срок обучения' }),
                        row({ A: 'Программирование' }),
                        row({ A: 'Python-разработчик', B: 'ПП', D: '228 900 ₽', H: '6 мес' }),
                        row({ A: 'Дизайн' }),
                        row({ A: 'Графический дизайнер', B: 'ПП', D: '241 290 ₽' }),
                    ],
                },
            ],
        };
        const manifest = buildManifest([book], [{ sheet: 'Все продукты', nameColumns: ['A'], firstDataRow: 3, headerRows: [2], singleCellHeaders: true }]);
        expect(manifest.programs.map((p) => [p.row, p.title, p.faculty])).toEqual([
            [4, 'Python-разработчик', 'Программирование'],
            [6, 'Графический дизайнер', 'Дизайн'],
        ]);
        expect(manifest.skipped.filter((s) => s.kind === 'faculty-header').map((s) => s.row)).toEqual([3, 5]);
    });

    it('повтор шапки листа ниже (блок ОГЭ/ЕГЭ) — шапка блока; строка данных с парой совпадений с шапкой — продукт', () => {
        const header = row({ A: 'Продукт', B: 'Категория слушателей', E: 'Набор групп', F: 'Стоимость', N: 'УП+Презентация' });
        const book: BookData = {
            id: 'ДПО',
            sheets: [
                {
                    name: 'Лист',
                    hidden: false,
                    rows: [
                        header,
                        row({ A: 'Математика', B: 'Подготовка к выпускным', E: 'Набор групп', F: '15990', N: 'УП+Презентация', C: 'пересдача', D: 'Абонемент' }),
                        header,
                        row({ A: 'Русский язык', F: '20990' }),
                    ],
                },
            ],
        };
        const manifest = buildManifest([book], [{ sheet: 'Лист', nameColumns: ['A'], firstDataRow: 2, headerRows: [1] }]);
        expect(manifest.programs.map((p) => p.row)).toEqual([2, 4]);
        expect(manifest.skipped).toContainEqual(expect.objectContaining({ row: 3, kind: 'block-header' }));
    });

    it('явная строка-заглушка (programRows) — запись, даже если растянута слиянием; явные шапки блоков', () => {
        const stub = 'Всегда актуальная информация по ОШ теперь по ссылке держателя';
        const book: BookData = {
            id: 'ЦП',
            sheets: [
                { name: 'Онлайн школа', hidden: false, rows: [row({}), row({ A: stub, B: stub, C: stub, D: stub })] },
                { name: 'Оплата', hidden: false, rows: [row({ A: 'Партнёр', B: 'Условия' }), row({ A: 'Сбербанк', B: 'Кредит' }), row({ A: 'Продукт', B: 'Скидка' }), row({ A: 'Рассрочка 0-0-6', B: '5.24' })] },
            ],
        };
        const manifest = buildManifest(
            [book],
            [
                { sheet: 'Онлайн школа', nameColumns: [], programRows: [2], title: 'Онлайн-школа: ссылка' },
                { sheet: 'Оплата', nameColumns: ['A'], firstDataRow: 2, headerRows: [1], blockHeaderRows: [3] },
            ],
        );
        expect(manifest.programs.map((p) => `${p.sheet}!${p.row}:${p.title}`)).toEqual(['Онлайн школа!2:Онлайн-школа: ссылка', 'Оплата!2:Сбербанк', 'Оплата!4:Рассрочка 0-0-6']);
    });

    it('вертикально объединённое название (Партнёры ТФ) — одна запись на партнёра', () => {
        const book: BookData = {
            id: 'ТФ',
            sheets: [{ name: 'Партнёры', hidden: false, rows: [row({ A: 'ТРЦ' }), row({ A: 'ТРЦ' }), row({}), row({ A: 'Театр' }), row({ A: 'Театр' })] }],
        };
        const manifest = buildManifest([book], [{ sheet: 'Партнёры', nameColumns: ['A'], firstDataRow: 1, mergedRepeat: true }]);
        expect(manifest.programs.map((p) => [p.row, p.title])).toEqual([
            [1, 'ТРЦ'],
            [4, 'Театр'],
        ]);
        expect(manifest.skipped.filter((s) => s.kind === 'merged-repeat').map((s) => s.row)).toEqual([2, 5]);
    });
});

// ---------- входы агентов ----------

describe('buildChunkInputs: листы второго прогона', () => {
    it('шапка из headerRows, контакты по заголовку не передаются, во входе target и sourceHint', () => {
        const book: BookData = {
            id: 'ДПО',
            sheets: [
                {
                    name: 'Реестр',
                    hidden: false,
                    rows: [
                        row({ A: 'Программа', B: 'Стоимость', C: 'Держатель', D: 'ФИО', E: 'Телефон контактного лица' }),
                        row({ A: 'Логистика', B: '23 000', C: 'ДРБ', D: 'Иванов И.И.', E: '+7 900 000-00-00' }),
                    ],
                },
            ],
        };
        const loaded: LoadedBook = { book, links: [], meta: [], hyperlinks: [] };
        const source: SheetSource = { sheet: 'Реестр', nameColumns: ['A'], firstDataRow: 2, excludeHeaders: CONTACT_HEADERS, hint: 'держатель — ДРБ' };
        const manifest = buildManifest([book], [source]);
        const [chunk] = buildChunkInputs({ loaded, source, manifest, linkOptions: { links: [], rules: [], mbRows: [], overrides: {}, excludedSheets: new Set() }, batch: 'b', chunkSize: 15, target: 'courses' });
        expect(chunk).toMatchObject({ target: 'courses', sourceHint: 'держатель — ДРБ' });
        expect(chunk.programs[0].cells.map((c) => `${c.column}:${c.header}`)).toEqual(['A:Программа', 'B:Стоимость', 'C:Держатель']);
    });
});

// ---------- сроки, целевые листы, ID ----------

describe('канон сроков второго прогона', () => {
    it.each([
        ['3 дня', '3 дн'],
        ['14 дней', '14 дн'],
        ['2 недели', '2 нед'],
        ['12 месяцев', '1 г'],
        ['24 месяца', '2 г'],
        ['18 месяцев', '1 г 6 мес'],
        ['1 мес.', '1 мес'],
    ])('«%s» -> «%s»', (raw, want) => {
        expect(normalizeDuration(raw)).toBe(want);
        expect(isCanonicalDuration(want)).toBe(true);
    });

    it('сроки в тексте ячейки: месяцы с часами, дни; диапазон не нормализуется', () => {
        expect(durationsIn('24 месяца (1800 часов)')).toEqual(['2 г']);
        expect(durationsIn('Длительность - 3 дня')).toEqual(['3 дн']);
        expect(normalizeDuration('7-14 дней')).toBeUndefined();
    });
});

describe('целевые листы и ID записей', () => {
    it('префикс ID и целевой лист по ID', () => {
        expect(recordId(TARGETS.courses, 7)).toBe('КРС-0007');
        expect(targetOfRecordId('СПР-0012')?.key).toBe('reference');
        expect(targetOfRecordId('ПРГ-0581')?.key).toBe('programs');
        const grid = toGrid([['product.id'], ['КРС-0003'], ['ПРГ-0900'], ['КРС-0011']]);
        expect(maxProgramNumber(grid, 0, 2, 'КРС')).toBe(11);
        expect(programId(12, 'КРС')).toBe('КРС-0012');
    });

    it('словарь полей фильтруется по колонке «Целевой лист» (пусто — лист программ)', () => {
        const sheet = TARGETS.courses.sheet;
        const grid = toGrid([['products.name'], ['Продукт'], [''], ['Название'], ['product.name']]);
        const dictionary = toGrid([
            ['ID поля'],
            ['product.name', 'A', '', '', '', '', '', 'смысл программ', 'текст'],
            ['product.name', 'B', '', '', '', '', '', 'смысл курсов', 'текст', '', '', '', '', '', '', sheet],
        ]);
        expect(fieldsOf(grid, dictionary, sheet)[0].meaning).toBe('смысл курсов');
        expect(fieldsOf(grid, dictionary)[0].meaning).toBe('смысл программ');
    });

    it('target.json: привязка пачки, без файла — лист программ, смена целевого листа запрещена', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'pu-target-'));
        try {
            expect((await resolveBatchTarget(dir)).key).toBe('programs');
            expect((await resolveBatchTarget(dir, 'courses')).idPrefix).toBe('КРС');
            expect((await resolveBatchTarget(dir)).key).toBe('courses');
            await expect(resolveBatchTarget(dir, 'reference')).rejects.toThrow(/уже привязана/);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('CLI: --target у header/extract-input/init-target, книги 1б', () => {
        expect(parseArgs(['header', '--batch', '1b-01-dpo-mti', '--target', 'courses'])).toMatchObject({ command: 'header', target: 'courses' });
        expect(parseArgs(['extract-input', '--book', 'dpo-mti', '--sheet', 'Общий реестр', '--batch', '1b-01-dpo-mti'])).toMatchObject({ book: 'dpo-mti' });
        expect(() => parseArgs(['merge', '--batch', 'x', '--target', 'courses'])).toThrow(/--target/);
        expect(() => parseArgs(['init-target', '--target', 'programs'])).toThrow(/courses \| reference/);
        expect(() => parseArgs(['header', '--batch', 'x', '--target', 'other'])).toThrow(/--target/);
    });

    it('лист-источник ищется по книге и без пробела в конце имени', () => {
        expect(sourceOf('ЦИ и Соло', 'cp').sheet).toBe('ЦИ и Соло ');
        expect(sourceOf('Главная', 'theatre').target).toBe('courses');
        expect(sourceOf('СПО', 'cp').target).toBeUndefined();
        expect(() => sourceOf('Нет такого', 'academy')).toThrow(/EXTRA_SOURCES/);
        for (const [book, sources] of Object.entries(EXTRA_SOURCES)) for (const s of sources) expect(s.target, `${book}/${s.sheet}`).toBeDefined();
    });
});

describe('связь МВА -> «МБ МВА» (trustLink)', () => {
    it('название не проходит сверку: строка по ссылке с пометкой', () => {
        const book: BookData = {
            id: 'ЦП',
            sheets: [
                { name: 'МВА', hidden: false, rows: [row({ A: 'Программа' }), row({ A: 'Executive МВА. Мастер делового администрирования', I: 'МБ' })] },
                { name: 'МБ МВА', hidden: false, rows: [row({ A: 'Критерий' }), row({ A: 'MBA Foundation (очно)' }), row({ A: 'Executive MBA (очно)' })] },
            ],
        };
        const result = linkPriceToMb(
            { sheet: 'МВА', row: 2, title: 'Executive МВА. Мастер делового администрирования' },
            { links: [{ sheet: 'МВА', column: 'I', row: 2, targetSheet: 'МБ МВА', targetRow: 3 }], rules: PRICE_LINK_RULES, mbRows: mbRowsOf(book), overrides: {}, excludedSheets: new Set() },
        );
        expect(result).toMatchObject({ via: 'по ссылке', targetRow: 3, note: TRUSTED_LINK_NOTE });
    });
});

// ---------- реестр ----------

describe('реестр: статусы второго прогона', () => {
    const batches = new Map([
        ['1b-01-dpo-mti', { id: '1b-01-dpo-mti', merged: false, inProgress: true, extracted: false }],
        ['1b-02-academy', { id: '1b-02-academy', sheet: 'Все продукты', merged: false, inProgress: true, extracted: true }],
    ]);
    const entry = (extra: Partial<PlanEntry>): PlanEntry => ({ title: 'x', type: 'курсы/ДПО', description: '', ...extra });

    it('1б с пачкой: по файлам пачки, только входы (dry-run) — «Второй прогон (1б)», есть ответы агентов — «В работе»; skip — «Не переносим»; без scope — «Не решено»', () => {
        const sheet = { title: 'x', hidden: false };
        expect(statusOf(sheet, entry({ scope: '1b', batch: '1b-01-dpo-mti' }), batches)).toBe(STATUSES.secondRun);
        expect(statusOf(sheet, entry({ scope: '1b', batch: '1b-02-academy' }), batches)).toBe(STATUSES.inProgress);
        expect(statusOf(sheet, entry({ scope: 'skip' }), batches)).toBe(STATUSES.skipped);
        expect(statusOf(sheet, entry({}), batches)).toBe(STATUSES.undecided);
    });

    it('строка реестра 1б: пачка и число программ манифеста листа-источника; «Не переносим» — «Переносить? = Нет»', () => {
        const book: SourceBook = {
            name: 'Академия',
            spreadsheetId: 'S',
            sheets: [
                { title: 'Все продукты', gid: 1, hidden: false, index: 0, values: [['a']] },
                { title: 'Дизайн', gid: 2, hidden: false, index: 1, values: [['b']] },
            ],
        };
        const states = new Map([['1b-02-academy', { id: '1b-02-academy', sheet: 'Все продукты', manifestPrograms: 192, merged: false, inProgress: true, extracted: true }]]);
        const { rows } = buildRegistryRows([book], states, { Академия: { 1: entry({ title: 'Все продукты', scope: '1b', batch: '1b-02-academy' }), 2: entry({ title: 'Дизайн', scope: 'skip' }) } });
        expect(rows.map((r) => [r.title, r.batch, r.status, r.manifestPrograms, r.transfer])).toEqual([
            ['Все продукты', '1b-02-academy', STATUSES.inProgress, 192, 'Да'],
            ['Дизайн', undefined, STATUSES.skipped, undefined, 'Нет'],
        ]);
    });
});

// ---------- команды с целевым листом курсов ----------

class FakeSummary implements SummaryGateway {
    constructor(public grids: Record<string, GridCell[][]>) {}

    async readGrid(sheet: string): Promise<SheetGrid> {
        if (!this.grids[sheet]) throw new Error(`Лист «${sheet}» не найден`);
        return { rows: this.grids[sheet].map((r) => [...r]) };
    }

    private set(sheet: string, r: number, c: number, cell: GridCell): void {
        const rows = (this.grids[sheet] ??= []);
        while (rows.length <= r) rows.push([]);
        while (rows[r].length <= c) rows[r].push({ value: '' });
        rows[r][c] = cell;
    }

    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly CellLink[] = []): Promise<void> {
        rows.forEach((cells, r) =>
            cells.forEach((value, c) => {
                const link = links.find((l) => l.row === r && l.column === c);
                this.set(sheet, startRow - 1 + r, c, link ? { value, hyperlink: link.url } : { value });
            }),
        );
    }

    async writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void> {
        rows.forEach((cells, r) => cells.forEach((value, c) => this.set(sheet, startRow - 1 + r, startColumn + c, { value })));
    }

    async writeCells(sheet: string, cells: readonly CellWrite[]): Promise<void> {
        for (const c of cells) this.set(sheet, c.row - 1, c.column, { value: c.value });
    }

    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        for (const r of this.grids[sheet] ?? []) if (r.length > index) r.splice(index, 0, ...Array.from({ length: count }, () => ({ value: '' })));
    }

    async writeHeader(sheet: string, header: Header): Promise<void> {
        header.rows.forEach((cells, r) => cells.forEach((value, c) => this.set(sheet, HEADER_OFFSET + r, c, { value })));
    }
}

const COURSES = TARGETS.courses.sheet;
const mtiBook: BookData = {
    id: 'ДПО МТИ',
    sheets: [
        {
            name: 'Общий реестр',
            hidden: false,
            rows: [
                row({ A: 'Сфера', B: 'Программа', E: 'БАЗОВЫЙ', W: 'Срок обучения', X: 'Ответственный' }),
                row({ A: 'Сфера', B: 'Программа', E: 'Базовая стоимость', W: 'Срок обучения' }),
                row({ A: 'Сфера', B: 'Программа', E: 'Базовая стоимость', W: 'Срок обучения' }),
                row({ A: 'Строительство', B: 'Безопасность строительства', E: '40000', W: '4 месяца', X: 'Петров @petrov' }),
                row({ A: 'Строительство', B: 'Водоснабжение', E: '40000', W: '3 месяца' }),
            ],
        },
    ],
};

describe('команды: целевой лист курсов (КРС)', () => {
    let dir: string;
    let summary: FakeSummary;
    let deps: CommandDeps;
    const sheets = new Set<string>();

    beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'pu-extras-'));
        const programs = toGrid([['programs.id'], ['Паспорт'], [''], ['ID'], ['program.id'], ['ПРГ-0001']]);
        summary = new FakeSummary({
            [SUMMARY.programsSheet]: programs.rows.map((r) => [...r]),
            [SUMMARY.dictionarySheet]: toGrid([['ID поля', 'Колонка (новый лист)'], ['program.id', 'A']]).rows.map((r) => [...r]),
            [SUMMARY.originSheet]: toGrid([['ID программы', 'ID поля', 'Значение', 'Источник', 'Способ', 'Примечание', 'Пачка']]).rows.map((r) => [...r]),
        });
        sheets.clear();
        sheets.add(SUMMARY.programsSheet);
        deps = {
            batchesDir: dir,
            summary,
            loadBook: async () => ({ book: mtiBook, links: [], meta: [], hyperlinks: [] }),
            log: () => undefined,
            sheets: {
                sheetState: async (title: string) => (sheets.has(title) ? { sheetId: 1 } : undefined),
                addSheet: async (title: string) => {
                    sheets.add(title);
                    summary.grids[title] = [];
                    return 2;
                },
            },
        };
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('init-target: --dry-run не пишет; запись создаёт лист с шапкой и строки словаря с «Целевым листом»; повтор ничего не пишет', async () => {
        const plan = await initTargetCommand(deps, { target: 'courses', dryRun: true });
        expect(plan).toMatchObject({ created: true, headerWritten: true, dictionaryRows: TARGETS.courses.initialFields.length });
        expect(summary.grids[COURSES]).toBeUndefined();

        await initTargetCommand(deps, { target: 'courses', dryRun: false });
        // шапка — под строкой-подписью: строка 1 пуста, ID полей в строке 5
        expect(summary.grids[COURSES][0]).toEqual([]);
        expect(summary.grids[COURSES][4].map((c) => c.value)).toEqual(TARGETS.courses.initialFields.map((f) => f.id));
        const dict = summary.grids[SUMMARY.dictionarySheet];
        expect(dict[0][15].value).toBe('Целевой лист');
        expect(dict.filter((r) => r[15]?.value === COURSES)).toHaveLength(TARGETS.courses.initialFields.length);
        expect(summary.grids[SUMMARY.programsSheet]).toHaveLength(6);

        const again = await initTargetCommand(deps, { target: 'courses', dryRun: false });
        expect(again).toMatchObject({ created: false, headerWritten: false, dictionaryRows: 0, writes: [] });
        await expect(initTargetCommand(deps, { target: 'programs', dryRun: true })).rejects.toThrow(/courses \| reference/);
    });

    it('header --target, extract-input, validate, merge с ID КРС-NNNN, reconcile; лист программ не меняется', async () => {
        await initTargetCommand(deps, { target: 'courses', dryRun: false });
        await expect(extractInputCommand(deps, { book: 'dpo-mti', sheet: 'Общий реестр', batch: '1b-01', chunk: 15 })).rejects.toThrow(/header --target courses/);

        const header = await headerCommand(deps, { batch: '1b-01', target: 'courses' });
        expect(header).toMatchObject({ target: 'courses', idPrefix: 'КРС', fields: TARGETS.courses.initialFields.length, dictionary: {} });
        const result = await extractInputCommand(deps, { book: 'dpo-mti', sheet: 'Общий реестр', batch: '1b-01', chunk: 15 });
        expect(result).toMatchObject({ programs: 2, chunks: 1, target: 'courses' });
        const input = JSON.parse(await readFile(join(dir, '1b-01', 'chunk-01.input.json'), 'utf8')) as ChunkInput;
        expect(input).toMatchObject({ target: 'courses', book: 'ДПО МТИ' });
        expect(input.sourceHint).toMatch(/МТИ/);
        expect(input.programs[0].cells.map((c) => c.column)).toEqual(['A', 'B', 'E', 'W']);
        expect(input.programs[0].cells.find((c) => c.column === 'E')?.header).toBe('БАЗОВЫЙ / Базовая стоимость');

        await writeFile(
            join(dir, '1b-01', 'chunk-01.output.json'),
            JSON.stringify({
                chunk: 1,
                programs: [
                    {
                        manifestId: 'ДПО МТИ!Общий реестр!R4',
                        values: [
                            { fieldId: 'product.name', value: 'Безопасность строительства', source: 'ДПО МТИ!Общий реестр!B4', method: 'скопировано' },
                            { fieldId: 'product.duration', value: '4 мес', source: 'ДПО МТИ!Общий реестр!W4', method: 'разобрано', note: 'в ячейке «4 месяца»' },
                            { fieldId: 'product.price', value: '40000', source: 'ДПО МТИ!Общий реестр!E4', method: 'скопировано' },
                        ],
                    },
                    { manifestId: 'ДПО МТИ!Общий реестр!R5', values: [{ fieldId: 'product.duration', value: '3 месяца', source: 'ДПО МТИ!Общий реестр!W5', method: 'скопировано' }] },
                ],
            }),
        );
        const validation = await validateCommand(deps, { batch: '1b-01' });
        expect(validation).toMatchObject({ passed: 3, rejected: 1 });

        const merge = await mergeCommand(deps, { batch: '1b-01', dryRun: false });
        expect(merge.assigned).toEqual([{ manifestId: 'ДПО МТИ!Общий реестр!R4', programId: 'КРС-0001', existing: false }]);
        const ids = summary.grids[COURSES][4].map((c) => c.value);
        const created = summary.grids[COURSES][5];
        expect(created[ids.indexOf('product.id')].value).toBe('КРС-0001');
        expect(created[ids.indexOf('product.duration')].value).toBe('4 мес');
        expect(created[ids.indexOf('service.batch')].value).toBe('1b-01');
        expect(summary.grids[SUMMARY.originSheet].at(-1)?.[0].value).toBe('КРС-0001');
        expect(summary.grids[SUMMARY.programsSheet]).toHaveLength(6);
        expect((await reconcileCommand(deps, { batch: '1b-01' })).ok).toBe(true);
    });

    it('add-fields: колонка в лист курсов, строка словаря своего листа; буквы строк словаря других листов не трогаются', async () => {
        await initTargetCommand(deps, { target: 'courses', dryRun: false });
        await headerCommand(deps, { batch: '1b-01', target: 'courses' });
        await writeFile(
            join(dir, '1b-01', 'new-fields.approved.json'),
            JSON.stringify([{ id: 'product.name_crm_do', group: 'Продукт', subgroup: '', title: 'Название в CRM (ДО)', meaning: 'm', type: 'текст', source: 's', example: '' }]),
        );
        const r = await addFieldsCommand(deps, { batch: '1b-01', dryRun: false });
        expect(r.added).toEqual([{ id: 'product.name_crm_do', column: 'O' }]);
        const dict = summary.grids[SUMMARY.dictionarySheet];
        expect(dict[1].map((c) => c.value).slice(0, 2)).toEqual(['program.id', 'A']);
        expect(dict.find((d) => d[0].value === 'product.name_crm_do')?.[15]?.value).toBe(COURSES);
        expect(dict.find((d) => d[0].value === 'service.batch' && d[15]?.value === COURSES)?.[1].value).toBe('Q');
    });
});
