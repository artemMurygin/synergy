import { describe, expect, it } from 'vitest';
import { InvalidRemoteSpecError } from '../../../domain/errors';
import {
    MAX_SPREADSHEET_OPERATIONS,
    SpreadsheetOperation,
    SpreadsheetOperations,
} from '../../../domain/google/spreadsheet-operations';

const bad = (input: unknown) => () => SpreadsheetOperation.of(input);

describe('SpreadsheetOperation.writeRange', () => {
    it('принимает значения и A1-диапазон', () => {
        const op = SpreadsheetOperation.of({
            type: 'writeRange',
            sheet: 'Лист1',
            range: 'A1:B2',
            values: [
                ['a', 1],
                [true, null],
            ],
        });
        expect(op).toMatchObject({ type: 'writeRange', sheet: 'Лист1', range: 'A1:B2' });
    });

    it('значение, начинающееся с = + - @, остаётся текстом', () => {
        const op = SpreadsheetOperation.of({
            type: 'writeRange',
            sheet: 'S',
            range: 'A1:D1',
            values: [['=SUM(A1)', '+1', '-2', '@x']],
        });
        if (op.type !== 'writeRange') throw new Error('type');
        expect(op.values[0]).toEqual([
            { text: '=SUM(A1)' },
            { text: '+1' },
            { text: '-2' },
            { text: '@x' },
        ]);
    });

    it('формула — только из поля formula и начинается с =', () => {
        const op = SpreadsheetOperation.of({
            type: 'writeRange',
            sheet: 'S',
            range: 'A1',
            values: [[{ formula: '=SUM(B1:B3)' }]],
        });
        if (op.type !== 'writeRange') throw new Error('type');
        expect(op.values[0]?.[0]).toEqual({ formula: '=SUM(B1:B3)' });
        expect(
            bad({ type: 'writeRange', sheet: 'S', range: 'A1', values: [[{ formula: 'SUM(1)' }]] }),
        ).toThrow(InvalidRemoteSpecError);
    });

    it('отклоняет некорректный диапазон и пустые значения', () => {
        for (const range of ['', 'A0', '1A', 'A1:', 'B2:A1', 'A1:B2:C3', 'Лист!A1'])
            expect(bad({ type: 'writeRange', sheet: 'S', range, values: [['x']] })).toThrow(
                InvalidRemoteSpecError,
            );
        expect(bad({ type: 'writeRange', sheet: 'S', range: 'A1', values: [] })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('отклоняет имя листа с запрещёнными символами или длиннее 100', () => {
        for (const sheet of ['', 'a/b', 'a[1]', 'a*', 'a?', 'a:b', "'x", 'x'.repeat(101)])
            expect(bad({ type: 'writeRange', sheet, range: 'A1', values: [['x']] })).toThrow(
                InvalidRemoteSpecError,
            );
    });
});

describe('SpreadsheetOperation: прочие', () => {
    it('formatRange требует хотя бы одно свойство и корректный цвет', () => {
        expect(
            SpreadsheetOperation.of({
                type: 'formatRange',
                sheet: 'S',
                range: 'A1:C1',
                bold: true,
            }),
        ).toMatchObject({ type: 'formatRange', bold: true });
        expect(bad({ type: 'formatRange', sheet: 'S', range: 'A1' })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(
            bad({ type: 'formatRange', sheet: 'S', range: 'A1', backgroundColor: 'red' }),
        ).toThrow(InvalidRemoteSpecError);
        expect(
            SpreadsheetOperation.of({
                type: 'formatRange',
                sheet: 'S',
                range: 'A1',
                backgroundColor: '#FFeeaa',
            }),
        ).toMatchObject({ backgroundColor: '#FFeeaa' });
    });

    it('conditionalFormat: условие из закрытого набора', () => {
        expect(
            SpreadsheetOperation.of({
                type: 'conditionalFormat',
                sheet: 'S',
                range: 'B2:B20',
                condition: { type: 'greaterThan', values: ['100'] },
                backgroundColor: '#ffcccc',
            }),
        ).toMatchObject({ type: 'conditionalFormat' });
        expect(
            bad({
                type: 'conditionalFormat',
                sheet: 'S',
                range: 'B2',
                condition: { type: 'script', values: [] },
                backgroundColor: '#ffcccc',
            }),
        ).toThrow(InvalidRemoteSpecError);
        expect(
            bad({
                type: 'conditionalFormat',
                sheet: 'S',
                range: 'B2',
                condition: { type: 'between', values: ['1'] },
                backgroundColor: '#ffcccc',
            }),
        ).toThrow(InvalidRemoteSpecError);
    });

    it('addSheet / removeSheet / renameSheet проверяют имена', () => {
        expect(SpreadsheetOperation.of({ type: 'addSheet', name: 'Итоги' })).toEqual({
            type: 'addSheet',
            name: 'Итоги',
        });
        expect(SpreadsheetOperation.of({ type: 'removeSheet', name: 'Итоги' }).type).toBe(
            'removeSheet',
        );
        expect(
            SpreadsheetOperation.of({ type: 'renameSheet', name: 'A', newName: 'B' }),
        ).toMatchObject({ newName: 'B' });
        expect(bad({ type: 'addSheet', name: 'a/b' })).toThrow(InvalidRemoteSpecError);
        expect(bad({ type: 'renameSheet', name: 'A', newName: '' })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('freeze и columnWidth', () => {
        expect(SpreadsheetOperation.of({ type: 'freeze', sheet: 'S', rows: 1 })).toMatchObject({
            rows: 1,
        });
        expect(bad({ type: 'freeze', sheet: 'S' })).toThrow(InvalidRemoteSpecError);
        expect(bad({ type: 'freeze', sheet: 'S', rows: -1 })).toThrow(InvalidRemoteSpecError);
        expect(
            SpreadsheetOperation.of({
                type: 'columnWidth',
                sheet: 'S',
                startColumn: 'A',
                endColumn: 'C',
                pixels: 120,
            }),
        ).toMatchObject({ pixels: 120 });
        expect(
            bad({ type: 'columnWidth', sheet: 'S', startColumn: 'C', endColumn: 'A', pixels: 120 }),
        ).toThrow(InvalidRemoteSpecError);
        expect(bad({ type: 'columnWidth', sheet: 'S', startColumn: 'A', pixels: 5 })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('addChart: тип из закрытого набора и диапазоны данных', () => {
        expect(
            SpreadsheetOperation.of({
                type: 'addChart',
                sheet: 'S',
                chartType: 'COLUMN',
                dataRanges: ['B1:B10'],
                categoryRange: 'A1:A10',
                title: 'Продажи',
            }),
        ).toMatchObject({ chartType: 'COLUMN' });
        expect(
            bad({ type: 'addChart', sheet: 'S', chartType: 'RADAR', dataRanges: ['B1:B10'] }),
        ).toThrow(InvalidRemoteSpecError);
        expect(bad({ type: 'addChart', sheet: 'S', chartType: 'PIE', dataRanges: [] })).toThrow(
            InvalidRemoteSpecError,
        );
        expect(bad({ type: 'addChart', sheet: 'S', chartType: 'PIE', dataRanges: ['zz'] })).toThrow(
            InvalidRemoteSpecError,
        );
    });

    it('неизвестный тип операции отклоняется', () => {
        expect(bad({ type: 'drop' })).toThrow(InvalidRemoteSpecError);
        expect(bad(null)).toThrow(InvalidRemoteSpecError);
    });
});

describe('SpreadsheetOperations.batch', () => {
    const op = { type: 'addSheet', name: 'X' };

    it('допускает до 200 операций', () => {
        expect(
            SpreadsheetOperations.batch(
                Array.from({ length: MAX_SPREADSHEET_OPERATIONS }, () => op),
            ),
        ).toHaveLength(200);
    });

    it('больше 200 — InvalidRemoteSpecError', () => {
        expect(() =>
            SpreadsheetOperations.batch(
                Array.from({ length: MAX_SPREADSHEET_OPERATIONS + 1 }, () => op),
            ),
        ).toThrow(InvalidRemoteSpecError);
    });
});
