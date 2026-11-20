import { describe, expect, it } from 'vitest';
import type { LoadedBook } from './book-loader';
import { buildChunkInputs, chunkFile, columnHeaders } from './extract-input';
import { buildManifest } from './manifest';
import { mbRowsOf } from './price-mb-link';
import { PRICE_LINK_RULES, PRICE_SOURCES } from './sources';
import { columnIndex, type BookData } from './types';

function row(cells: Record<string, string>): string[] {
    const result: string[] = [];
    for (const [column, value] of Object.entries(cells)) result[columnIndex(column)] = value;
    return Array.from(result, (c) => c ?? '');
}

const faculty = 'ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол';
const book: BookData = {
    id: 'ЦП',
    sheets: [
        {
            name: 'СПО',
            hidden: false,
            rows: [
                [],
                [],
                [],
                row({ B: 'Господдержка', C: 'Специальность', H: 'ПКО Очная форма', I: 'ПКО Очная форма' }),
                row({ B: 'Господдержка', C: 'Специальность', H: '9 кл.', I: '11 кл.' }),
                row({ B: faculty, C: faculty, D: faculty, E: faculty }),
                row({ B: '+', C: 'Дизайн 54.02.01', D: 'Дизайнер', H: '290 000/ 255 000 2 г 10 мес', V: 'МБ СПО', W: 'УП' }),
                row({ C: 'Архитектура 07.02.01', D: 'Архитектор', H: 'пароль: 123' }),
            ],
        },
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
    links: [{ sheet: 'СПО', column: 'V', row: 7, targetSheet: 'МБ СПО', targetRow: 2 }],
    hyperlinks: [
        { sheet: 'СПО', cell: 'W7', url: 'https://drive.google.com/up' },
        { sheet: 'СПО', cell: 'V7', location: "'МБ СПО'!2:2", url: 'https://docs.google.com/spreadsheets/d/B/edit#gid=5&range=2:2' },
    ],
};

const source = PRICE_SOURCES.find((s) => s.sheet === 'СПО')!;
const manifest = buildManifest([book], [source]);
const linkOptions = { links: loaded.links, rules: PRICE_LINK_RULES, mbRows: mbRowsOf(book), overrides: {}, excludedSheets: new Set<string>() };

describe('columnHeaders', () => {
    it('склеивает различающиеся значения строк шапки', () => {
        expect(columnHeaders(book.sheets[0], [4, 5])[7]).toBe('ПКО Очная форма / 9 кл.');
        expect(columnHeaders(book.sheets[0], [4, 5])[1]).toBe('Господдержка');
    });
});

describe('buildChunkInputs', () => {
    const chunks = buildChunkInputs({ loaded, source, manifest, linkOptions, batch: '01-spo', chunkSize: 1, existing: new Map([['ЦП!СПО!R7', 'ПРГ-0001']]) });

    it('делит манифест на чанки нужного размера', () => {
        expect(chunks.map((c) => [c.chunk, c.chunks, c.programs.map((p) => p.manifestId)])).toEqual([
            [1, 2, ['ЦП!СПО!R7']],
            [2, 2, ['ЦП!СПО!R8']],
        ]);
        expect(chunkFile(3, 'input')).toBe('chunk-03.input.json');
    });

    it('отдаёт сырые ячейки с адресом, заголовком колонки и гиперссылками', () => {
        const program = chunks[0].programs[0];
        expect(program.cells).toContainEqual({ ref: 'ЦП!СПО!H7', column: 'H', header: 'ПКО Очная форма / 9 кл.', value: '290 000/ 255 000 2 г 10 мес' });
        expect(program.cells).toContainEqual({ ref: 'ЦП!СПО!W7', column: 'W', header: '', value: 'УП', hyperlinks: ['https://drive.google.com/up'] });
        expect(program.existingProgramId).toBe('ПРГ-0001');
    });

    it('добавляет заголовок факультета выше и строку МБ по итогу связи', () => {
        const program = chunks[0].programs[0];
        expect(program.facultyHeader).toEqual({ ref: 'ЦП!СПО!B6', row: 6, text: faculty });
        const mb = program.related.find((r) => r.relation === 'methodical_base')!;
        expect(mb).toMatchObject({ via: 'по ссылке', sheet: 'МБ СПО', row: 2 });
        expect(mb.cells).toContainEqual({ ref: 'ЦП!МБ СПО!E2', column: 'E', header: 'О программе', value: 'Текст о дизайне' });
    });

    it('не передаёт ячейки с секретами, а перечисляет их', () => {
        const program = chunks[1].programs[0];
        expect(program.cells.some((c) => c.ref === 'ЦП!СПО!H8')).toBe(false);
        expect(program.redacted).toEqual(['ЦП!СПО!H8']);
    });
});

describe('buildChunkInputs: контекст для «Вуза» и «Уровня»', () => {
    it('передаёт книгу, лист, блок, заголовок факультета и ячейку шапки блока', () => {
        const rows = [...book.sheets[0].rows];
        rows.splice(5, 0, row({ B: 'Направление подготовки', H: 'Стоимость' }));
        const withBlock: BookData = { id: 'ЦП', sheets: [{ ...book.sheets[0], rows }, book.sheets[1]] };
        const blockLoaded: LoadedBook = { book: withBlock, meta: [], links: [], hyperlinks: [] };
        const blockManifest = buildManifest([withBlock], [source]);
        const [chunk] = buildChunkInputs({ loaded: blockLoaded, source, manifest: blockManifest, linkOptions: { ...linkOptions, links: [], mbRows: mbRowsOf(withBlock) }, batch: '01-spo', chunkSize: 15 });
        expect(chunk).toMatchObject({ book: 'ЦП', sheet: 'СПО' });
        expect(chunk.programs[0]).toMatchObject({
            manifestId: 'ЦП!СПО!R8',
            block: 'СПО',
            faculty,
            facultyHeader: { ref: 'ЦП!СПО!B7', row: 7, text: faculty },
            blockHeaderRow: 6,
            blockHeader: { ref: 'ЦП!СПО!B6', row: 6, text: 'Направление подготовки' },
        });
    });
});

describe('buildChunkInputs: перекрещённые ссылки на МБ (АСПОРД 16/17)', () => {
    it('помечает обе строки: crossedWith и note, строка МБ — по названию', () => {
        const crossedLoaded: LoadedBook = {
            ...loaded,
            links: [
                { sheet: 'СПО', column: 'V', row: 7, targetSheet: 'МБ СПО', targetRow: 3 },
                { sheet: 'СПО', column: 'V', row: 8, targetSheet: 'МБ СПО', targetRow: 2 },
            ],
        };
        const rows = [...book.sheets[0].rows];
        rows[7] = row({ C: 'Архитектура 07.02.01', D: 'Архитектор', V: 'МБ СПО' });
        const crossedBook: BookData = { id: 'ЦП', sheets: [{ ...book.sheets[0], rows }, book.sheets[1]] };
        const [chunk] = buildChunkInputs({
            loaded: { ...crossedLoaded, book: crossedBook },
            source,
            manifest: buildManifest([crossedBook], [source]),
            linkOptions: { ...linkOptions, links: crossedLoaded.links, mbRows: mbRowsOf(crossedBook) },
            batch: '04-asp',
            chunkSize: 15,
        });
        const mb = (i: number) => chunk.programs[i].related.find((r) => r.relation === 'methodical_base')!;
        expect(mb(0)).toMatchObject({ via: 'по названию (ссылка неверна)', row: 2, crossedWith: 'ЦП!СПО!R8', link: { targetRow: 3 } });
        expect(mb(0).note).toMatch(/перекрещена со строкой прайса 8/);
        expect(mb(1)).toMatchObject({ row: 3, crossedWith: 'ЦП!СПО!R7' });
    });
});
