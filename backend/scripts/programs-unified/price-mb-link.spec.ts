import { describe, expect, it } from 'vitest';
import type { InternalLink } from '../../src/modules/sheets-qa/infrastructure/internal-links';
import type { LinkRelationRule } from '../../src/modules/sheets-qa/sheets-qa.config';
import { linkPriceAll, linkPriceToMb, type MbRow } from './price-mb-link';

const rules: LinkRelationRule[] = [
    {
        sheet: 'МАГ',
        column: 'R',
        relation: 'methodical_base',
        targetSheet: 'МБ МАГ',
        title: { source: ['D'], target: ['C'] },
    },
    { sheet: 'БАКСПЦ', column: 'Z', relation: 'methodical_base', targetSheet: 'МБ БАК' },
];
const mb: MbRow[] = [
    { sheet: 'МБ МАГ', row: 3, title: 'Менеджмент в образовании' },
    { sheet: 'МБ МАГ', row: 4, title: 'Юриспруденция' },
    { sheet: 'МБ БАК', row: 9, title: 'Психология' },
];
const link = (over: Partial<InternalLink>): InternalLink => ({
    sheet: 'МАГ', column: 'R', row: 7, targetSheet: 'МБ МАГ', targetRow: 3, ...over,
});
const base = { rules, mbRows: mb, overrides: {}, excludedSheets: new Set(['МБ Лагерь']) };

describe('linkPriceToMb', () => {
    it('берёт связь по гиперссылке', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 7, title: 'Менеджмент в образовании' }, { ...base, links: [link({})] });
        expect(result).toMatchObject({ via: 'гиперссылка', targetSheet: 'МБ МАГ', targetRow: 3 });
        expect(result.note).toBeUndefined();
    });

    it('помечает ссылку на строку с другим названием, не исправляя её', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 7, title: 'Юриспруденция' }, { ...base, links: [link({})] });
        expect(result).toMatchObject({ via: 'гиперссылка', targetRow: 3, note: 'link target has a different name; verify' });
    });

    it('без ссылки ищет по названиям с пометкой', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 8, title: 'Юриспруденция' }, { ...base, links: [] });
        expect(result).toMatchObject({ via: 'по названиям', targetSheet: 'МБ МАГ', targetRow: 4, note: 'по названиям' });
    });

    it('возвращает «нет связи», если названия не похожи', () => {
        const result = linkPriceToMb({ sheet: 'МАГ', row: 8, title: 'Космонавтика' }, { ...base, links: [] });
        expect(result.via).toBe('нет');
    });

    it('ссылка на неучитываемый лист не ошибка: цель помечена', () => {
        const result = linkPriceToMb(
            { sheet: 'МАГ', row: 7, title: 'Лагерь' },
            { ...base, links: [link({ targetSheet: 'МБ Лагерь', targetRow: 2 })] },
        );
        expect(result).toMatchObject({ via: 'гиперссылка', targetSheet: 'МБ Лагерь', note: 'лист не учитывается' });
    });

    it('ссылка `null!` ведёт на лист правила', () => {
        const result = linkPriceToMb(
            { sheet: 'БАКСПЦ', row: 5, title: 'Психология' },
            { ...base, links: [link({ sheet: 'БАКСПЦ', column: 'Z', row: 5, targetSheet: 'null', targetRow: 9 })] },
        );
        expect(result).toMatchObject({ targetSheet: 'МБ БАК', targetRow: 9 });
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
        const rows: MbRow[] = [...mb, { sheet: 'МБ квалификация', row: 2, title: 'Проект' }, { sheet: 'МБ ПО', row: 5, title: 'Психолог-консультант' }];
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
        expect(results[1]).toMatchObject({ via: 'гиперссылка', targetSheet: 'МБ квалификация', targetRow: 2 });
        expect(results[2]).toMatchObject({ via: 'по названиям', targetSheet: 'МБ ПО', targetRow: 5, note: 'по названиям' });
    });
});
