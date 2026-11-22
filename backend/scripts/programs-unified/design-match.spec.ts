import { describe, expect, it } from 'vitest';
import { designProgramsOf, designSheetOf, dictionaryValuesOf, matchDesignPrograms, ORG_NAMES, type DesignProgram } from './design-match';
import type { ManifestProgram } from './manifest';
import type { SheetGrid } from './sheet-merge';

const design = (programId: string, name: string, code: string, org = 'Синергия', level = 'Колледж'): DesignProgram => ({
    programId,
    row: 0,
    org,
    level,
    name,
    code,
    values: {},
});

const program = (row: number, title: string, sheet = 'СПО'): ManifestProgram => ({
    id: `ЦП!${sheet}!R${row}`,
    book: 'ЦП',
    sheet,
    row,
    block: sheet,
    faculty: 'ФАКУЛЬТЕТ ДИЗАЙНА',
    title,
});

describe('designSheetOf', () => {
    it.each([
        ['Синергия', 'Колледж', 'СПО'],
        ['Синергия', 'Бак', 'БАК/СПЦ'],
        ['Синергия', 'СПЦ', 'БАК/СПЦ'],
        ['Синергия', 'МАГ', 'МАГ'],
        ['Синергия', 'АСП', 'АСП/ОРД'],
        ['МТИ', 'БАК', 'МТИ'],
        ['МАП', 'СПО', 'МАП'],
    ])('%s / %s -> %s', (org, level, sheet) => {
        expect(designSheetOf(org, level)).toBe(sheet);
    });
});

describe('matchDesignPrograms', () => {
    const manifest = [
        program(10, 'Дизайн (по отраслям) 54.02.01 / Дизайнер'),
        program(29, 'Дизайн (по отраслям) 54.02.01 / Дизайнер'),
        program(30, 'Дизайн (по отраслям) 54.02.01 / Дизайнер (дизайн костюма)'),
        program(31, 'Архитектура 07.02.01 / Архитектор'),
    ];
    const cells = (_sheet: string, row: number): string[] => [manifest.find((p) => p.row === row)?.title ?? ''];
    const ranges = { СПО: [[29, 31]] as [number, number][] };

    it('один к одному внутри диапазона дизайна; одинаковые направления различаются квалификацией и порядком', () => {
        const result = matchDesignPrograms(
            [
                design('ПРГ-0001', 'Дизайн (по отраслям) Дизайнер', '54.02.01'),
                design('ПРГ-0002', 'Дизайн (по отраслям) Дизайнер (дизайн костюма)', '54.02.01'),
                design('ПРГ-0003', 'Архитектура Архитектор', '07.02.01'),
            ],
            manifest,
            cells,
            ranges,
        );
        expect(result.matches.map((m) => [m.programId, m.row])).toEqual([
            ['ПРГ-0001', 29],
            ['ПРГ-0002', 30],
            ['ПРГ-0003', 31],
        ]);
        expect(result.unmatched).toEqual([]);
    });

    it('без подходящей строки — в списке несопоставленных с причиной', () => {
        const result = matchDesignPrograms([design('ПРГ-0009', 'Ветеринария', '36.02.01')], manifest, cells, ranges);
        expect(result.matches).toEqual([]);
        expect(result.unmatched).toEqual([{ programId: 'ПРГ-0009', reason: 'строка в СПО не найдена' }]);
    });
});

describe('designProgramsOf', () => {
    it('берёт строки ПРГ с пачкой design-expert или без пачки, имя — из специальности/направления/профиля/квалификации', () => {
        const ids = ['program.id', 'org.name', 'program.level', 'program.specialty', 'program.direction', 'program.profile', 'program.direction_code', 'program.qualification', 'service.batch'];
        const grid: SheetGrid = {
            rows: [
                [{ value: 'programs.id' }],
                [{ value: 'Паспорт' }],
                [],
                [],
                ids.map((value) => ({ value })),
                ['ПРГ-0001', 'Синергия', 'Колледж', 'Дизайн   ', '', '', '54.02.01', 'Дизайнер', 'design-expert'].map((value) => ({ value })),
                ['ПРГ-0051', 'Синергия', 'Колледж', 'Право', '', '', '40.02.04', 'Юрист', '01-spo'].map((value) => ({ value })),
            ],
        };
        const designs = designProgramsOf(grid);
        expect(designs.map((d) => [d.programId, d.name, d.code, d.row])).toEqual([['ПРГ-0001', 'Дизайн Дизайнер', '54.02.01', 6]]);
    });
});

describe('dictionaryValuesOf', () => {
    it('«Вуз» и «Уровень» — из утверждённых справочников, прочие справочники и сочетания «Вуз / Уровень» — из строк дизайна', () => {
        const ids = ['program.id', 'org.name', 'program.level', 'program.form', 'service.batch', 'service.review_status'];
        const grid: SheetGrid = {
            rows: [
                ['programs.id', '', '', '', 'не переносим', ''],
                ['Паспорт', '', '', '', 'Служебные', ''],
                ['', '', '', '', '', ''],
                ids,
                ids,
                ['ПРГ-0001', 'Синергия', 'СПО', 'Очная', 'design-expert', 'проверено экспертом'],
                ['ПРГ-0002', 'Синергия', 'СПО', 'Очная', 'design-expert', 'проверено экспертом'],
                ['ПРГ-0003', 'МТИ', 'БАК', 'Заочная', '', ''],
                ['ПРГ-0004', 'Синергия ', 'колледж спо', 'Дистант', '01-spo', 'черновик'],
            ].map((r) => r.map((value) => ({ value }))),
        };
        const fields = [
            { id: 'org.name', type: 'справочник' },
            { id: 'program.level', type: 'справочник' },
            { id: 'program.form', type: 'справочник' },
            { id: 'service.review_status', type: 'справочник' },
            { id: 'program.id', type: 'ПРГ-NNNN' },
        ];
        expect(dictionaryValuesOf(grid, fields)).toEqual({
            fields: { 'org.name': [...ORG_NAMES], 'program.level': ['СПО', 'БАК', 'СПЦ', 'МАГ', 'АСП', 'ОРД'], 'program.form': ['Очная', 'Заочная'] },
            combinations: [
                { org: 'Синергия', level: 'СПО', sheet: 'СПО', programs: ['ПРГ-0001', 'ПРГ-0002'] },
                { org: 'МТИ', level: 'БАК', sheet: 'МТИ', programs: ['ПРГ-0003'] },
            ],
        });
    });
});
