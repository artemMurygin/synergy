import { describe, expect, it } from 'vitest';
import type { DesignMatch, DesignProgram } from './design-match';
import { designProvenance, dictionaryColumns, provenanceExcluded, provenanceOriginRow, summarizeProvenance } from './design-provenance';
import type { FieldInfo } from './summary-table';

const field = (id: string, kind: 'number' | 'text' = 'text'): FieldInfo => ({
    id,
    column: '',
    group: '',
    subgroup: '',
    title: id,
    meaning: '',
    type: '',
    kind,
    values: '',
    source: '',
    questions: '',
});

const fields = [
    field('program.id'),
    field('program.qualification'),
    field('price', 'number'),
    field('duration'),
    field('available'),
    field('faculty'),
    field('level'),
    field('content.about'),
    field('program.direction_code'),
];

const design = (programId: string, values: Record<string, string>): DesignProgram => ({
    programId,
    row: 0,
    org: 'Синергия',
    level: 'Колледж',
    name: '',
    code: '',
    values: { 'program.id': programId, ...values },
});

// строка 29: H — цена/срок, D — квалификация, J — «-»; строка 30: цена в H другая
const rows: Record<number, string[]> = {
    29: ['', '+', 'Дизайн 54.02.01', 'Дизайнер', '', '', '', '310 000/ 255 000 3 г 10 мес', '', '-'],
    30: ['', '', 'Архитектура', 'Архитектор', '', '', '', '320 000/ 255 000 2 г 10 мес', '', ''],
};
const matches: DesignMatch[] = [
    { programId: 'ПРГ-0001', manifestId: 'ЦП!СПО!R29', sheet: 'СПО', row: 29, score: 1 },
    { programId: 'ПРГ-0002', manifestId: 'ЦП!СПО!R30', sheet: 'СПО', row: 30, score: 1 },
];

describe('designProvenance (пачка 0)', () => {
    const entries = designProvenance({
        bookId: 'ЦП',
        designs: [
            design('ПРГ-0001', {
                'program.qualification': 'Дизайнер',
                price: '310 000',
                duration: '3 г 10 мес',
                available: '-',
                faculty: 'ФАКУЛЬТЕТ ДИЗАЙНА',
                level: 'Колледж',
                'content.about': 'текст МБ',
                'program.direction_code': '54.02.01',
            }),
            design('ПРГ-0002', { price: '330 000', available: '-' }),
            design('ПРГ-0003', { price: '1' }),
        ],
        matches,
        fields,
        rowCells: (_sheet, row) => rows[row] ?? [],
        facultyHeader: () => ({ ref: 'ЦП!СПО!B28', text: 'ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол' }),
    });
    const of = (programId: string, fieldId: string) => entries.find((e) => e.programId === programId && e.fieldId === fieldId);

    it('находит ячейку-источник и способ', () => {
        expect(of('ПРГ-0001', 'program.qualification')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!D29', method: 'скопировано' });
        expect(of('ПРГ-0001', 'price')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!H29', method: 'разобрано' });
        expect(of('ПРГ-0001', 'duration')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!H29' });
        expect(of('ПРГ-0001', 'faculty')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!B28', method: 'протянуто' });
    });

    it('расхождение — когда в колонке поля другое значение', () => {
        expect(of('ПРГ-0002', 'price')).toMatchObject({ status: 'расходится', source: 'ЦП!СПО!H30' });
        expect(of('ПРГ-0002', 'price')?.note).toMatch(/^расходится с источником: в ячейке «320 000/);
    });

    it('«-» при пустой ячейке колонки — выведено с пометкой; значение из шапки колонки — протянуто', () => {
        expect(of('ПРГ-0002', 'available')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!J30', method: 'выведено' });
        expect(of('ПРГ-0001', 'level')).toMatchObject({ status: 'не найдено' });
        const withHeader = designProvenance({
            bookId: 'ЦП',
            designs: [design('ПРГ-0001', { price: '310 000', duration: '4 г' }), design('ПРГ-0002', { price: '320 000', duration: '4 г' })],
            matches,
            fields: [field('price', 'number'), { ...field('duration'), source: 'ЦП: СПО!H' }],
            rowCells: (_sheet, row) => (row === 29 ? ['', '', '', '', '', '', '', '310 000/ 255 000'] : ['', '', '', '', '', '', '', '320 000/ 285 000']),
            columnHeader: (_sheet, column) => (column === 7 ? [{ ref: 'ЦП!СПО!H5', text: 'Очная 4 г' }] : []),
        });
        expect(withHeader.find((e) => e.fieldId === 'duration')).toMatchObject({ status: 'подтверждено', source: 'ЦП!СПО!H5', method: 'протянуто' });
    });

    it('не найдено — значение без ячейки, несопоставленная программа', () => {
        expect(of('ПРГ-0001', 'level')).toMatchObject({ status: 'не найдено' });
        expect(of('ПРГ-0003', 'price')?.note).toBe('источник не найден: строка прайса не сопоставлена');
    });

    it('МБ, коды и ID не проверяются', () => {
        expect(of('ПРГ-0001', 'content.about')).toBeUndefined();
        expect(of('ПРГ-0001', 'program.direction_code')).toBeUndefined();
        expect(of('ПРГ-0001', 'program.id')).toBeUndefined();
        expect(provenanceExcluded('service.batch')).toBe(true);
    });

    it('сводка и строка «Происхождения»', () => {
        const summary = summarizeProvenance(entries);
        expect(summary.confirmed + summary.diverges + summary.notFound).toBe(entries.length);
        expect(summary.diverges).toBe(1);
        expect(provenanceOriginRow(of('ПРГ-0001', 'price')!, '00-design')).toEqual(['ПРГ-0001', 'price', '310 000', 'ЦП!СПО!H29', 'разобрано', '', '00-design']);
    });
});

describe('designProvenance: короткие значения', () => {
    it('«Да» не подтверждается словом «Дизайн» в ячейке', () => {
        const entries = designProvenance({
            bookId: 'ЦП',
            designs: [design('ПРГ-0001', { available: 'Да' }), design('ПРГ-0002', { available: 'Да' })],
            matches,
            fields: [field('available')],
            rowCells: () => ['', '', 'Дизайн'],
        });
        expect(entries.map((e) => e.status)).toEqual(['не найдено', 'не найдено']);
    });
});

describe('dictionaryColumns', () => {
    it('разбирает колонки листов из источника словаря', () => {
        expect(dictionaryColumns('ЦП: СПО!H, БАК/СПЦ!J; МБ СПО!E')).toEqual([
            { sheet: 'СПО', column: 7 },
            { sheet: 'БАК/СПЦ', column: 9 },
            { sheet: 'МБ СПО', column: 4 },
        ]);
        expect(dictionaryColumns('—')).toEqual([]);
    });
});
