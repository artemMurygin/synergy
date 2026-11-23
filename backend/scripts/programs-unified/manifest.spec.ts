import { describe, expect, it } from 'vitest';
import { buildManifest, isSheetNote } from './manifest';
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

describe('buildManifest: строка данных со словами шапки — программа, а не шапка блока', () => {
    it('ячейки «МБ ВО», «Срок 4 года», «Стоимость 290 000» не делают строку шапкой', () => {
        const book: BookData = {
            id: 'ЦП',
            sheets: [
                {
                    name: 'БАК/СПЦ',
                    hidden: false,
                    rows: [
                        row('', '', '', 'Направление программы', 'Форма обучения', 'Срок', 'Стоимость', 'МБ'),
                        row('', '+', '', 'Лечебное дело - 31.05.01', 'Срок 4 года', 'Стоимость 290 000', 'МБ ВО', 'МБ'),
                    ],
                },
            ],
        };
        const m = buildManifest([book], [{ sheet: 'БАКСПЦ', nameColumns: ['D'] }], () => 1);
        expect(m.skipped.map((s) => [s.row, s.kind])).toEqual([[1, 'block-header']]);
        expect(m.programs.map((p) => p.row)).toEqual([2]);
    });

    it('находит лист АСП/ОРД по имени из sheets-qa (АСПОРД)', () => {
        const book: BookData = { id: 'ЦП', sheets: [{ name: 'АСП/ОРД', hidden: false, rows: [row('', '', 'Экономика')] }] };
        const m = buildManifest([book], [{ sheet: 'АСПОРД', nameColumns: ['C'] }], () => 1);
        expect(m.programs.map((p) => p.id)).toEqual(['ЦП!АСП/ОРД!R1']);
    });
});

describe('buildManifest: факультет в колонке строки программы (МАП, колонка A)', () => {
    // как в оригинале ЦП!МАП: строка уровня по всей ширине, шапка колонок, факультет — в A той же строки, что программа
    const book: BookData = {
        id: 'ЦП',
        sheets: [
            {
                name: 'МАП',
                hidden: false,
                rows: [
                    row('КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП'), // 1
                    row('Факультет Площадка обучения', 'Код направления', 'Господдержка', 'Специальность', 'Квалификация в дипломе'), // 2
                    row('ФАКУЛЬТЕТ МЕНЕДЖМЕНТА м. Измайлово', '46.01.03', '', 'Делопроизводитель', 'Делопроизводитель'), // 3
                    row('ФАКУЛЬТЕТ ДИЗАЙНА м. Измайлово', '54.02.01', ' +', 'Дизайн (по отраслям)', 'Дизайнер'), // 4
                    row('', '43.01.09', '', 'Повар, кондитер', ''), // 5: факультет не указан — берётся заголовок выше
                ],
            },
        ],
    };

    it('faculty заполняется из колонки A своей строки; шапка колонок — шапка блока, не программа', () => {
        const m = buildManifest([book], [{ sheet: 'МАП', nameColumns: ['D', 'E'], facultyColumn: 'A', blocks: [{ name: 'колледж', rows: [1, 10] }] }], () => 1);
        expect(m.programs.map((p) => [p.row, p.faculty, p.title])).toEqual([
            [3, 'ФАКУЛЬТЕТ МЕНЕДЖМЕНТА м. Измайлово', 'Делопроизводитель / Делопроизводитель'],
            [4, 'ФАКУЛЬТЕТ ДИЗАЙНА м. Измайлово', 'Дизайн (по отраслям) / Дизайнер'],
            [5, 'КОЛЛЕДЖ МАП', 'Повар, кондитер'],
        ]);
        expect(m.skipped.map((s) => [s.row, s.kind])).toEqual([
            [1, 'faculty-header'],
            [2, 'block-header'],
        ]);
    });

    it('без facultyColumn факультет строки не берётся (поведение остальных листов не меняется)', () => {
        const m = buildManifest([book], [{ sheet: 'МАП', nameColumns: ['D', 'E'], blocks: [{ name: 'колледж', rows: [1, 10] }] }], () => 1);
        expect(m.programs.map((p) => p.faculty)).toEqual(['КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП', 'КОЛЛЕДЖ МАП']);
    });
});

describe('buildManifest: заголовки Филиалов и шапки колонок с кодом направления', () => {
    it('растянутый заголовок филиала с пометкой «ОБЩЕЖИТИЕ…» и шапка «Код направления / Господдержка / Специальность» — не программы', () => {
        const name = 'Омский филиал Университета «Синергия»';
        const note = 'ОБЩЕЖИТИЕ предоставляют';
        const book: BookData = {
            id: 'ЦП',
            sheets: [
                {
                    name: 'Филиалы',
                    hidden: false,
                    rows: [
                        row(name, name, name, name, name, name, name, note, note, note, note, note, note), // 1
                        row('Код направления', 'Господдержка', 'Специальность', 'Наименование образовательной программы', '9 кл. 2 г 10 мес'), // 2
                        row('09.02.11', ' +', 'Разработка и управление ПО', 'Программист', '80 000 3 г 10 мес'), // 3
                        row('БАКАЛАВРИАТ', 'БАКАЛАВРИАТ', 'БАКАЛАВРИАТ', 'БАКАЛАВРИАТ', 'БАКАЛАВРИАТ', 'набор на 02.2027'), // 4
                        row('40.03.01', '', 'Юриспруденция', 'Гражданско-правовой', '120 000'), // 5
                    ],
                },
            ],
        };
        const m = buildManifest([book], [{ sheet: 'Филиалы', nameColumns: ['C', 'D'] }], () => 1);
        expect(m.skipped.map((s) => [s.row, s.kind])).toEqual([
            [1, 'faculty-header'],
            [2, 'block-header'],
            [4, 'faculty-header'],
        ]);
        expect(m.programs.map((p) => [p.row, p.faculty])).toEqual([
            [3, name],
            [5, 'БАКАЛАВРИАТ'],
        ]);
    });
});

describe('buildManifest: пометки листа — не заголовки факультета (МТИ, МАП)', () => {
    const banner = 'Программа Старт Up (на выбор) 1. Архитектурно-строительное проектирование 2. Промышленная безопасность';
    const book: BookData = {
        id: 'ЦП',
        sheets: [
            {
                name: 'МТИ',
                hidden: false,
                rows: [
                    row('БАКАЛАВРИАТ МТИ', 'БАКАЛАВРИАТ МТИ', 'БАКАЛАВРИАТ МТИ', 'БАКАЛАВРИАТ МТИ', 'БАКАЛАВРИАТ МТИ'), // 1
                    row('Код направления', 'Господдержка', 'Направление', 'Профиль', 'Стоимость'), // 2
                    row(banner, banner, banner, banner, banner), // 3: баннер
                    row('08.03.01', '', 'Строительство', 'ПГС', '159 500'), // 4
                    row('Набор закрыт', 'Набор закрыт', 'Набор закрыт', 'Набор закрыт', 'Набор закрыт'), // 5: пометка
                    row('09.03.03', '', 'Прикладная информатика', 'ИС', '159 500'), // 6
                ],
            },
        ],
    };

    it('баннер «Программа Старт Up» и «Набор закрыт» — пропуски `note`, факультет остаётся от заголовка выше', () => {
        const m = buildManifest([book], [{ sheet: 'МТИ', nameColumns: ['C', 'D'], blocks: [{ name: 'бакалавриат', rows: [1, 10] }] }], () => 1);
        expect(m.programs.map((p) => [p.row, p.faculty])).toEqual([
            [4, 'БАКАЛАВРИАТ МТИ'],
            [6, 'БАКАЛАВРИАТ МТИ'],
        ]);
        expect(m.skipped.map((s) => [s.row, s.kind])).toEqual([
            [1, 'faculty-header'],
            [2, 'block-header'],
            [3, 'note'],
            [5, 'note'],
        ]);
    });

    it('isSheetNote не принимает за пометку обычные заголовки факультетов и вузов', () => {
        expect(['ФАКУЛЬТЕТ ДИЗАЙНА м. Сокол Ленинградский проспект, 80Г', 'КОЛЛЕДЖ ОМСКОГО ФИЛИАЛА', 'Южный федеральный университет', 'Бакалавриат'].filter(isSheetNote)).toEqual([]);
        expect(['РЕГЛАМЕНТ ПО СКИДКАМ МТИ', 'ПО - Профессиональное обучение (курс 2 164 ч.)', 'С 30.09.2026г полностью закрыт набор на прямое ВО !', 'Все цены за академическое образование'].every(isSheetNote)).toBe(true);
    });
});
