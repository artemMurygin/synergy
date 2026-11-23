import { describe, expect, it } from 'vitest';
import type { InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import type { LinkRelationRule } from '../../src/modules/sheets-qa/sheets-qa.config';
import { crossedLinks, linkPriceAll, linkPriceToMb, mbRowsOf, type MbLinkResult, type MbRow } from './price-mb-link';
import type { BookData } from './types';

const rules: LinkRelationRule[] = [
    {
        sheet: 'МАГ',
        column: 'R',
        relation: 'methodical_base',
        targetSheet: 'МБ МАГ',
        title: { source: ['D'], target: ['C'] },
    },
    { sheet: 'БАКСПЦ', column: 'Z', relation: 'methodical_base', targetSheet: 'МБ БАК' },
    { sheet: 'СПО', column: 'V', relation: 'methodical_base', targetSheet: 'МБ СПО' },
];
const mb: MbRow[] = [
    { sheet: 'МБ МАГ', row: 3, title: 'Менеджмент в образовании' },
    { sheet: 'МБ МАГ', row: 4, title: 'Юриспруденция' },
    { sheet: 'МБ БАК', row: 9, title: 'Психология' },
];
const link = (over: Partial<InternalLink>): InternalLink => ({
    sheet: 'МАГ', column: 'R', row: 7, targetSheet: 'МБ МАГ', targetRow: 3, ...over,
});
const base = { rules, mbRows: mb, overrides: {}, excludedSheets: new Set(['МБ Лагерь', 'МБ ПО ']) };

describe('linkPriceToMb', () => {
    it('ссылка ведёт на строку с тем же названием — «по ссылке»', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 7, title: 'Менеджмент в образовании' }, { ...base, links: [link({})] });
        expect(result).toMatchObject({ via: 'по ссылке', targetSheet: 'МБ МАГ', targetRow: 3 });
        expect(result.note).toBeUndefined();
    });

    it('без ссылки ищет по названиям с пометкой', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 8, title: 'Юриспруденция' }, { ...base, links: [] });
        expect(result).toMatchObject({ via: 'по названиям', targetSheet: 'МБ МАГ', targetRow: 4, note: 'по названиям' });
    });

    it('возвращает «нет МБ», если названия не похожи', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 8, title: 'Космонавтика' }, { ...base, links: [] });
        expect(result.via).toBe('нет МБ');
    });

    it('ссылка на неучитываемый лист не ошибка: цель помечена', () => {
        const result = linkPriceToMb(
            { sheet: 'МАГ', row: 7, title: 'Лагерь' },
            { ...base, links: [link({ targetSheet: 'МБ Лагерь', targetRow: 2 })] },
        );
        expect(result).toMatchObject({ via: 'лист не учитывается', targetSheet: 'МБ Лагерь', note: 'лист не учитывается' });
    });

    it('ссылка `null!` ведёт на лист правила', () => {
        const result = linkPriceToMb(
            { sheet: 'БАКСПЦ', row: 5, title: 'Психология' },
            { ...base, links: [link({ sheet: 'БАКСПЦ', column: 'Z', row: 5, targetSheet: 'null', targetRow: 9 })] },
        );
        expect(result).toMatchObject({ via: 'по ссылке', targetSheet: 'МБ БАК', targetRow: 9 });
    });

    it('переопределение из sheets-qa действует раньше названий', () => {
        const result = linkPriceToMb(
            { sheet: 'МАГ', row: 9, title: 'Что-то' },
            { ...base, links: [], overrides: { 'МАГ!9': 'МБ МАГ!4' } },
        );
        expect(result).toMatchObject({ via: 'переопределение', targetSheet: 'МБ МАГ', targetRow: 4 });
    });

    it('находит связи на МБ квалификация и МБ ПО, не только на МБ', () => {
        const allRules: LinkRelationRule[] = [
            ...rules,
            { sheet: 'БАКСПЦ', column: 'G', relation: 'qualification_project', targetSheet: 'МБ квалификация' },
            { sheet: 'БАКСПЦ', column: 'H', relation: 'profession', targetSheet: 'МБ ПО' },
        ];
        const rows: MbRow[] = [...mb, { sheet: 'МБ квалификация', row: 2, title: 'Психолог-консультант' }, { sheet: 'МБ ПО', row: 5, title: 'Психолог-консультант' }];
        const results = linkPriceAll(
            { sheet: 'БАКСПЦ', row: 10, title: 'Психолог-консультант' },
            {
                ...base,
                rules: allRules,
                mbRows: rows,
                links: [link({ sheet: 'БАКСПЦ', column: 'G', row: 10, targetSheet: 'МБ квалификация', targetRow: 2 })],
            },
        );
        expect(results.map((r) => r.relation)).toEqual(['methodical_base', 'qualification_project', 'profession']);
        expect(results[1]).toMatchObject({ via: 'по ссылке', targetSheet: 'МБ квалификация', targetRow: 2 });
        expect(results[2]).toMatchObject({ via: 'по названиям', targetSheet: 'МБ ПО', targetRow: 5, note: 'по названиям' });
    });
});

describe('ссылка «прайс -> МБ» проверяется по названию (ссылки Google не сдвигаются при вставке строк в МБ)', () => {
    // МБ СПО 17-21 — дизайн; ссылки прайса СПО 29-33 указывают на строку ниже (18-22).
    const spoMb: MbRow[] = [
        { sheet: 'МБ СПО', row: 16, title: 'Анимация и анимационное кино (относится к комиксам)' },
        { sheet: 'МБ СПО', row: 17, title: 'Дизайн (по отраслям)' },
        { sheet: 'МБ СПО', row: 18, title: 'Дизайнер (дизайн костюма)' },
        { sheet: 'МБ СПО', row: 19, title: 'Промышленный дизайнер' },
        { sheet: 'МБ СПО', row: 20, title: 'Графический дизайнер' },
        { sheet: 'МБ СПО', row: 21, title: 'Архитектура' },
        { sheet: 'МБ СПО', row: 22, title: 'Специалист по туризму и гостеприимству' },
        { sheet: 'МБ СПО', row: 40, title: 'Сестринское дело' },
    ];
    const spo = { ...base, mbRows: spoMb };
    const spoLink = (row: number, targetRow: number): InternalLink => ({ sheet: 'СПО', column: 'V', row, targetSheet: 'МБ СПО', targetRow });

    it('ссылка на строку ниже: находит строку по названию в окрестности', () => {
        const result = linkPriceToMb(
            { sheet: 'СПО', row: 29, title: 'Дизайн (по отраслям) 54.02.01 / Дизайнер' },
            { ...spo, links: [spoLink(29, 18)] },
        );
        expect(result).toMatchObject({ via: 'по названию (ссылка неверна)', targetSheet: 'МБ СПО', targetRow: 17 });
        expect(result.link).toMatchObject({ targetSheet: 'МБ СПО', targetRow: 18 });
    });

    it('из похожих строк окрестности выбирает лучшую по названию', () => {
        const result = linkPriceToMb(
            { sheet: 'СПО', row: 30, title: 'Дизайн (по отраслям) 54.02.01 / Дизайнер (дизайн костюма)' },
            { ...spo, links: [spoLink(30, 19)] },
        );
        expect(result).toMatchObject({ via: 'по названию (ссылка неверна)', targetRow: 18 });
    });

    it('строки нет в окрестности — ищет по всему листу МБ', () => {
        const result = linkPriceToMb({ sheet: 'СПО', row: 5, title: 'Сестринское дело 34.02.01' }, { ...spo, links: [spoLink(5, 3)] });
        expect(result).toMatchObject({ via: 'по названию (ссылка неверна)', targetRow: 40 });
    });

    it('ссылка неверна и названия нет в МБ — «нет МБ»', () => {
        const result = linkPriceToMb({ sheet: 'СПО', row: 6, title: 'Космонавтика' }, { ...spo, links: [spoLink(6, 20)] });
        expect(result).toMatchObject({ via: 'нет МБ' });
        expect(result.link).toMatchObject({ targetRow: 20 });
    });

    it('ссылка на строку с похожим, но не лучшим названием: в окрестности есть точное — ссылка неверна', () => {
        const trade: MbRow[] = [
            { sheet: 'МБ СПО', row: 34, title: 'Торговое дело Специалист торгового дела (управление потребительской ценностью в индустрии wellness)' },
            { sheet: 'МБ СПО', row: 35, title: 'Торговое дело Специалист торгового дела (Предпринимательство)' },
        ];
        const result = linkPriceToMb(
            { sheet: 'СПО', row: 48, title: 'Торговое дело 38.02.08 / Специалист торгового дела (управление потребительской ценностью в индустрии wellness)' },
            { ...base, mbRows: trade, links: [spoLink(48, 35)] },
        );
        expect(result).toMatchObject({ via: 'по названию (ссылка неверна)', targetRow: 34 });
    });

    it('ссылка неверна, по названию не найдено — действует переопределение sheets-qa', () => {
        const result = linkPriceToMb(
            { sheet: 'СПО', row: 52, title: 'Разработка и управление программным обеспечением 09.02.11 / Программист' },
            { ...spo, links: [spoLink(52, 38)], overrides: { 'СПО!52': 'МБ СПО!36' } },
        );
        expect(result).toMatchObject({ via: 'переопределение', targetSheet: 'МБ СПО', targetRow: 36 });
        expect(result.link).toMatchObject({ targetRow: 38 });
    });

    it('ссылка из другой колонки (колонки прайса сдвинулись) тоже берётся, если ведёт на лист правила', () => {
        const result = linkPriceToMb(
            { sheet: 'БАК/СПЦ', row: 8, title: 'Психология' },
            { ...base, links: [link({ sheet: 'БАК/СПЦ', column: 'AA', row: 8, targetSheet: 'МБ БАК', targetRow: 9 })] },
        );
        expect(result).toMatchObject({ via: 'по ссылке', targetSheet: 'МБ БАК', targetRow: 9 });
    });
});

describe('имена листов Google и xlsx', () => {
    it('программа манифеста {АСП/ОРД, 16} находит правила sheets-qa (АСПОРД) и переопределение 16↔17', () => {
        const aspRules: LinkRelationRule[] = [
            { sheet: 'АСПОРД', column: 'H', relation: 'methodical_base', targetSheet: 'МБ АСП', rows: [[6, 43]] },
        ];
        const results = linkPriceAll(
            { sheet: 'АСП/ОРД', row: 16, title: 'Экономика' },
            { ...base, rules: aspRules, links: [], mbRows: [], overrides: { 'АСПОРД!16': 'МБ АСП!17' } },
        );
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ via: 'переопределение', relation: 'methodical_base', targetSheet: 'МБ АСП', targetRow: 17 });
    });
});

describe('«МБ ПО » с пробелом (D11)', () => {
    const poRules: LinkRelationRule[] = [{ sheet: 'БАКСПЦ', column: 'I', relation: 'profession', targetSheet: 'МБ ПО' }];
    const poRows: MbRow[] = [
        { sheet: 'МБ ПО', row: 3, title: 'Вожатый: организатор и наставник детского отдыха' },
        { sheet: 'МБ ПО ', row: 3, title: 'Вожатый: организатор и наставник детского отдыха' },
    ];
    const poLink = link({ sheet: 'БАК/СПЦ', column: 'I', row: 20, targetSheet: 'МБ ПО ', targetRow: 3 });

    it('ссылка на «МБ ПО » помечается «лист не учитывается», описание ищется в «МБ ПО» по названию', () => {
        const [result] = linkPriceAll(
            { sheet: 'БАК/СПЦ', row: 20, title: 'Вожатый: организатор и наставник детского отдыха' },
            { ...base, rules: poRules, mbRows: poRows, links: [poLink] },
        );
        expect(result).toMatchObject({
            via: 'по названиям',
            relation: 'profession',
            targetSheet: 'МБ ПО',
            targetRow: 3,
            note: 'по названиям',
            linkNote: 'лист не учитывается',
        });
        expect(result.link).toMatchObject({ targetSheet: 'МБ ПО ' });
    });
});

describe('mbRowsOf', () => {
    it('берёт название из C (МБ СПО, МБ БАК) и B (МБ МАП) с первой строки данных', () => {
        const book: BookData = {
            id: 'ЦП',
            sheets: [
                { name: 'МБ СПО', hidden: false, rows: [['ЦП', 'Факультет', 'Специальность'], ['ЦП', 'Ф', 'Дизайн (по отраслям)']] },
                { name: 'МБ МАП', hidden: false, rows: [['Направление', 'Профиль'], ['КОЛЛЕДЖ', 'Туризм и гостеприимство']] },
                { name: 'МБ ПО ', hidden: false, rows: [['x'], ['', '', '', 'Вожатый']] },
                { name: 'СПО', hidden: false, rows: [['x']] },
            ],
        };
        expect(mbRowsOf(book)).toEqual([
            { sheet: 'МБ СПО', row: 2, title: 'Дизайн (по отраслям)' },
            { sheet: 'МБ МАП', row: 2, title: 'Туризм и гостеприимство' },
        ]);
    });
});

describe('связи кроме МБ сверяются по тексту ячейки со ссылкой', () => {
    it('проект «Квалификация»: название в ячейке прайса, а не название программы', () => {
        const qRules: LinkRelationRule[] = [{ sheet: 'СПО', column: 'F', relation: 'qualification_project', targetSheet: 'МБ квалификация' }];
        const cells: string[] = [];
        cells[5] = 'Комьюнити-менеджмент\n';
        const [result] = linkPriceAll(
            { sheet: 'СПО', row: 7, title: 'Сестринское дело 34.02.01 / Медицинская сестра', cells },
            {
                ...base,
                rules: qRules,
                mbRows: [
                    { sheet: 'МБ квалификация', row: 2, title: 'Комьюнити-менеджмент' },
                    { sheet: 'МБ квалификация', row: 12, title: 'Графический дизайнер' },
                ],
                links: [{ sheet: 'СПО', column: 'F', row: 7, targetSheet: 'МБ квалификация', targetRow: 2 }],
            },
        );
        expect(result).toMatchObject({ via: 'по ссылке', relation: 'qualification_project', targetRow: 2 });
    });
});

describe('crossedLinks', () => {
    const r = (row: number, target: number, link: number): { row: number; links: MbLinkResult[] } => ({
        row,
        links: [{ via: 'по названию (ссылка неверна)', relation: 'methodical_base', targetSheet: 'МБ АСП', targetRow: target, link: { column: 'H', targetSheet: 'МБ АСП', targetRow: link } }],
    });
    it('находит пару строк, чьи ссылки ведут на строки МБ друг друга', () => {
        expect(crossedLinks([r(16, 11, 10), r(17, 10, 11), r(24, 14, 15)])).toEqual([
            { relation: 'methodical_base', row: 16, withRow: 17 },
            { relation: 'methodical_base', row: 17, withRow: 16 },
        ]);
    });
    it('сдвиг ссылок на одну строку — не перекрещивание', () => {
        expect(crossedLinks([r(8, 2, 3), r(9, 3, 4)])).toEqual([]);
    });
});
