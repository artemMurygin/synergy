import { describe, expect, it } from 'vitest';
import { validateChunk, type ChunkOutput } from './chunk-validate';
import type { ChunkInput } from './extract-input';
import type { FieldInfo } from './summary-table';

const field = (id: string, kind: 'number' | 'text' = 'text'): FieldInfo => ({
    id,
    column: 'A',
    group: '',
    subgroup: '',
    title: id,
    meaning: '',
    type: kind === 'number' ? 'деньги, ₽' : 'текст',
    kind,
    values: '',
    source: '',
    questions: '',
});

const fields = [field('price', 'number'), field('duration'), field('faculty'), field('content.about'), field('material.up'), field('program.id')];

const input: ChunkInput = {
    batch: '01-spo',
    chunk: 1,
    chunks: 1,
    book: 'ЦП',
    sheet: 'СПО',
    programs: [
        {
            manifestId: 'ЦП!СПО!R7',
            row: 7,
            title: 'Дизайн',
            block: 'СПО',
            faculty: 'ФАКУЛЬТЕТ ДИЗАЙНА',
            facultyHeader: { ref: 'ЦП!СПО!B6', row: 6, text: 'ФАКУЛЬТЕТ ДИЗАЙНА' },
            existingProgramId: 'ПРГ-0001',
            cells: [
                { ref: 'ЦП!СПО!H7', column: 'H', header: '9 кл.', value: '290 000/ 255 000 2 г 10 мес' },
                { ref: 'ЦП!СПО!W7', column: 'W', header: 'УП', value: 'УП', hyperlinks: ['https://drive/up'] },
            ],
            related: [
                {
                    relation: 'methodical_base',
                    via: 'по ссылке',
                    sheet: 'МБ СПО',
                    row: 2,
                    cells: [{ ref: 'ЦП!МБ СПО!E2', column: 'E', header: 'О программе', value: 'Текст о  дизайне' }],
                },
            ],
            redacted: [],
        },
        { manifestId: 'ЦП!СПО!R8', row: 8, title: 'Шапка', block: 'СПО', faculty: '', cells: [], related: [], redacted: [] },
        { manifestId: 'ЦП!СПО!R9', row: 9, title: 'Забыта', block: 'СПО', faculty: '', cells: [], related: [], redacted: [] },
    ],
};

const v = (fieldId: string, value: string, source: string, method = 'скопировано', extra: object = {}) => ({ fieldId, value, source, method, ...extra });

describe('validateChunk (D6, D9)', () => {
    const output: ChunkOutput = {
        chunk: 1,
        programs: [
            {
                manifestId: 'ЦП!СПО!R7',
                values: [
                    v('price', '290 000', 'ЦП!СПО!H7', 'разобрано'),
                    v('duration', '2 г 10 мес', 'ЦП!СПО!H7', 'разобрано'),
                    v('faculty', 'ФАКУЛЬТЕТ ДИЗАЙНА', 'ЦП!СПО!B6', 'протянуто'),
                    v('content.about', 'Текст о дизайне', 'ЦП!МБ СПО!E2', 'по ссылке'),
                    v('material.up', 'УП', 'ЦП!СПО!W7', 'скопировано', { hyperlink: 'https://drive/up' }),
                    v('price', '310 000', 'ЦП!СПО!H7', 'разобрано'),
                    v('new.field', 'x', 'ЦП!СПО!H7'),
                    v('proposed.field', '255 000', 'ЦП!СПО!H7', 'разобрано'),
                    v('program.id', 'ПРГ-1', 'ЦП!СПО!H7'),
                    v('duration', '', 'ЦП!СПО!H7'),
                ],
            },
            { manifestId: 'ЦП!СПО!R8', dropReason: 'не программа' },
            { manifestId: 'ЦП!СПО!R99', values: [v('price', '1', 'ЦП!СПО!H99')] },
        ],
    };
    const result = validateChunk(input, output, fields, new Set(['proposed.field']));
    const program = result.programs.find((p) => p.manifestId === 'ЦП!СПО!R7')!;

    it('пропускает значения, подтверждённые ячейками входа, включая протянутые и предложенные поля', () => {
        expect(program.values.map((x) => x.fieldId)).toEqual(['price', 'duration', 'faculty', 'content.about', 'material.up', 'proposed.field']);
        expect(program.existingProgramId).toBe('ПРГ-0001');
    });

    it('отказы с причиной: повтор поля, неизвестное поле, служебное поле, чужая программа', () => {
        const codes = result.rejected.map((r) => [r.fieldId, r.code]);
        expect(codes).toEqual(
            expect.arrayContaining([
                ['price', 'duplicate-field'],
                ['new.field', 'unknown-field'],
                ['program.id', 'reserved-field'],
                ['price', 'unknown-program'],
            ]),
        );
    });

    it('учитывает отброшенные и пропущенные агентом программы', () => {
        expect(result.programs.find((p) => p.manifestId === 'ЦП!СПО!R8')).toMatchObject({ dropReason: 'не программа', values: [] });
        expect(result.summary.missingPrograms).toEqual(['ЦП!СПО!R9']);
        expect(result.summary.dropped).toBe(1);
    });

    it('проверяет цифры, ячейку вне входа, гиперссылку и способ', () => {
        const second = validateChunk(
            input,
            {
                chunk: 1,
                programs: [
                    {
                        manifestId: 'ЦП!СПО!R7',
                        values: [
                            v('price', '300 000', 'ЦП!СПО!H7', 'разобрано'),
                            v('duration', '2 г', 'ЦП!СПО!Z7'),
                            v('material.up', 'УП', 'ЦП!СПО!W7', 'скопировано', { hyperlink: 'https://other' }),
                            v('faculty', 'X', 'ЦП!СПО!H7', 'угадано'),
                            v('content.about', 'Описание', '', 'выведено'),
                        ],
                    },
                ],
            },
            fields,
        );
        expect(second.rejected.map((r) => r.code)).toEqual([
            'source-not-in-input',
            'hyperlink-not-in-cell',
            'unknown-method',
            'number-not-in-cell',
            'derived-without-note',
        ]);
    });

    it('`выведено` с примечанием проходит и уходит эксперту', () => {
        const third = validateChunk(
            input,
            { chunk: 1, programs: [{ manifestId: 'ЦП!СПО!R7', values: [v('duration', '2 г 10 мес', '', 'выведено', { note: 'по сроку 11 кл.' })] }] },
            fields,
        );
        expect(third.programs[0].expertReview).toEqual(['duration']);
    });
});

describe('validateChunk: словарь эксперта', () => {
    it('значение поля-справочника — только из словаря (по строкам дизайна), без новых написаний', () => {
        const dict = [...fields, field('org.name'), field('program.level')];
        const output: ChunkOutput = {
            chunk: 1,
            programs: [
                {
                    manifestId: 'ЦП!СПО!R7',
                    values: [
                        { fieldId: 'org.name', value: 'Синергия', source: 'ЦП!СПО!B6', method: 'выведено', note: 'по листу-источнику ЦП!СПО' },
                        { fieldId: 'program.level', value: 'колледж (СПО)', source: 'ЦП!СПО!B6', method: 'выведено', note: 'по листу-источнику ЦП!СПО' },
                    ],
                },
            ],
        };
        const result = validateChunk(input, output, dict, new Set(), { 'org.name': ['Синергия', 'МТИ', 'МАП'], 'program.level': ['Колледж', 'Бак'] });
        expect(result.programs.find((p) => p.manifestId === 'ЦП!СПО!R7')?.values.map((v) => v.fieldId)).toEqual(['org.name']);
        expect(result.rejected).toEqual([expect.objectContaining({ fieldId: 'program.level', code: 'not-in-dictionary' })]);
    });
});

describe('validateChunk: прочерк = пусто', () => {
    it('«-», «—», «–» значением не пишутся ни одним способом', () => {
        const output: ChunkOutput = {
            chunk: 1,
            programs: [
                {
                    manifestId: 'ЦП!СПО!R7',
                    values: [
                        { fieldId: 'price', value: '-', source: 'ЦП!СПО!H7', method: 'скопировано' },
                        { fieldId: 'duration', value: ' — ', source: '', method: 'выведено', note: 'x' },
                        { fieldId: 'faculty', value: '–', source: 'ЦП!СПО!B6', method: 'протянуто' },
                    ],
                },
            ],
        };
        const result = validateChunk(input, output, fields);
        expect(result.rejected.map((r) => r.code)).toEqual(['dash-placeholder', 'dash-placeholder', 'dash-placeholder']);
        expect(result.programs.find((p) => p.manifestId === 'ЦП!СПО!R7')?.values).toEqual([]);
    });
});

describe('validateChunk: срок из заголовка колонки', () => {
    const withHeader: ChunkInput = {
        ...input,
        programs: [
            {
                ...input.programs[0],
                existingProgramId: undefined,
                cells: [
                    { ref: 'ЦП!МТИ!H27', column: 'H', header: '11 кл (ЕГЭ) / иностр. граждане 4 г 6 мес', value: '159 500/\n90 000' },
                    { ref: 'ЦП!МТИ!J27', column: 'J', header: 'ВО 3 г 6 мес', value: '159 500/\n90 000' },
                ],
            },
        ],
    };
    const durationFields = [field('offer.distance.grade11.duration'), field('offer.distance.vo.duration')];

    it('срок, которого нет в ячейке, но есть в заголовке её колонки, проходит как `разобрано`', () => {
        const output: ChunkOutput = {
            chunk: 1,
            programs: [
                {
                    manifestId: 'ЦП!СПО!R7',
                    values: [
                        { fieldId: 'offer.distance.grade11.duration', value: '4 г 6 мес', source: 'ЦП!МТИ!H27', method: 'разобрано', note: 'в заголовке колонки' },
                        { fieldId: 'offer.distance.vo.duration', value: '4 г 6 мес', source: 'ЦП!МТИ!J27', method: 'разобрано' },
                    ],
                },
            ],
        };
        const result = validateChunk(withHeader, output, durationFields);
        expect(result.programs[0].values.map((x) => x.fieldId)).toEqual(['offer.distance.grade11.duration']);
        expect(result.rejected.map((r) => [r.fieldId, r.code])).toEqual([['offer.distance.vo.duration', 'text-not-in-cell']]);
    });
});
