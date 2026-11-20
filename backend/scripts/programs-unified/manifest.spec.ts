import { describe, expect, it } from 'vitest';
import { buildManifest } from './manifest';
import type { BookData } from './types';

const row = (...cells: string[]): string[] => cells;

const price: BookData = {
    id: 'ЦП',
    sheets: [
        {
            name: 'МАП',
            hidden: false,
            rows: [
                row('шапка'), // 1
                row(), // 2
                row('Факультет А', 'Факультет А', 'Факультет А', 'Факультет А', 'Факультет А'), // 3: слияние
                row('', '', '', 'Экономика', 'Банковское дело'), // 4
                row(), // 5: пустая
                row('', '', '', 'Право', ''), // 6
                row('Факультет Б'), // 7: заголовок (только левая колонка)
                row('', '', '', 'Менеджмент', ''), // 8: второй блок
                row('', '+', '', '', ''), // 9: есть данные, нет названия
                row(), // 10 хвост
                row(), // 11 хвост
            ],
        },
        { name: 'Очная школа', hidden: true, rows: [row('x')] },
        { name: 'МБ ПО ', hidden: false, rows: [row('x')] },
    ],
};

describe('buildManifest', () => {
    const manifest = buildManifest(
        [price],
        [
            {
                sheet: 'МАП',
                nameColumns: ['D', 'E'],
                blocks: [
                    { name: 'колледж', rows: [3, 6] },
                    { name: 'бакалавриат', rows: [7, 20] },
                ],
            },
        ],
        () => 3,
    );

    it('строит программы с листом, строкой, блоком, факультетом и названием', () => {
        expect(manifest.programs).toEqual([
            { id: 'ЦП!МАП!R4', book: 'ЦП', sheet: 'МАП', row: 4, block: 'колледж', faculty: 'Факультет А', title: 'Экономика / Банковское дело' },
            { id: 'ЦП!МАП!R6', book: 'ЦП', sheet: 'МАП', row: 6, block: 'колледж', faculty: 'Факультет А', title: 'Право' },
            { id: 'ЦП!МАП!R8', book: 'ЦП', sheet: 'МАП', row: 8, block: 'бакалавриат', faculty: 'Факультет Б', title: 'Менеджмент' },
        ]);
    });

    it('записывает пропуски с причиной и не создаёт строк для хвоста', () => {
        expect(manifest.skipped.map((s) => [s.row, s.kind])).toEqual([
            [3, 'faculty-header'],
            [5, 'empty-row'],
            [7, 'faculty-header'],
            [9, 'no-title'],
        ]);
        expect(manifest.skipped.every((s) => s.reason.length > 0)).toBe(true);
    });

    it('пропускает скрытые листы и «МБ ПО » с пробелом', () => {
        expect(manifest.skippedSheets).toEqual([
            { book: 'ЦП', sheet: 'Очная школа', reason: 'скрытый лист' },
            { book: 'ЦП', sheet: 'МБ ПО ', reason: 'лист не учитывается' },
        ]);
    });

    it('программы и пропуски вместе покрывают каждую строку данных ровно раз', () => {
        const rows = [...manifest.programs, ...manifest.skipped].map((x) => x.row).sort((a, b) => a - b);
        expect(rows).toEqual([3, 4, 5, 6, 7, 8, 9]);
    });
});

describe('buildManifest: шапки блоков, имена листов, отсутствующие листы', () => {
    const book: BookData = {
        id: 'ЦП',
        sheets: [
            {
                name: 'БАК/СПЦ',
                hidden: false,
                rows: [
                    row('', '', '', 'Направление программы', 'Форма обучения', 'Срок', 'Стоимость', 'МБ'),
                    row('', '', '', 'Психология', 'очная'),
                ],
            },
        ],
    };

    it('пропускает шапку блока с причиной и использует имя листа как в Google', () => {
        const m = buildManifest([book], [{ sheet: 'БАКСПЦ', nameColumns: ['D'] }], () => 1);
        expect(m.skipped.map((s) => [s.row, s.kind])).toEqual([[1, 'block-header']]);
        expect(m.programs.map((p) => p.id)).toEqual(['ЦП!БАК/СПЦ!R2']);
    });

    it('сообщает о листе-источнике, которого нет в книгах', () => {
        const m = buildManifest([book], [{ sheet: 'МТИ', nameColumns: ['C'] }], () => 1);
        expect(m.programs).toEqual([]);
        expect(m.skippedSheets).toEqual([{ book: '', sheet: 'МТИ', reason: 'лист-источник не найден ни в одной книге' }]);
    });
});
