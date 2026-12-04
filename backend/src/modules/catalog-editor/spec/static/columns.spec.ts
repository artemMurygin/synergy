import { describe, expect, it } from 'vitest';
import {
    COURSE_COLUMNS,
    PROGRAM_COLUMNS,
    escapeText,
    flexWidths,
    formatAmount,
    formatEdited,
    formatPriceRange,
    recordColumns,
    textOrDash,
} from '../../../../../static/catalog-editor/columns.js';

const NBSP = ' ';

describe('колонки записей (мастера Catalog Head Row xYMLy / Catalog Row H92z8)', () => {
    it('программы: ширины по мастеру', () => {
        expect(PROGRAM_COLUMNS.map((c) => [c.id, c.width])).toEqual([
            ['expand', 48],
            ['id', 84],
            ['title', 352],
            ['level', 140],
            ['organisation', 140],
            ['offers', 80],
            ['price', 184],
            ['edited', 124],
        ]);
    });

    it('программы: заголовки и выравнивание', () => {
        expect(PROGRAM_COLUMNS.map((c) => c.title)).toEqual([
            '',
            'ID',
            'Программа',
            'Уровень',
            'Организация',
            'Вариантов',
            'Цена в год',
            'Изменено',
        ]);
        const right = PROGRAM_COLUMNS.filter((c) => c.align === 'right').map((c) => c.id);
        expect(right).toEqual(['offers', 'price']);
    });

    it('курсы: те же ширины, другие заголовки', () => {
        expect(COURSE_COLUMNS.map((c) => c.width)).toEqual(PROGRAM_COLUMNS.map((c) => c.width));
        expect(COURSE_COLUMNS[2].title).toBe('Курс');
        expect(COURSE_COLUMNS[3].title).toBe('Вид курса');
        expect(COURSE_COLUMNS[6].title).toBe('Цена за курс');
    });

    it('сортировка: ID, название и «Изменено» передают поле сортировки серверу', () => {
        const sortable = Object.fromEntries(
            PROGRAM_COLUMNS.filter((c) => c.sort).map((c) => [c.id, c.sort]),
        );
        expect(sortable).toEqual({ id: 'source_id', title: 'title', edited: 'updated_at' });
    });

    it('recordColumns выбирает набор по виду записи и бросает на неизвестном', () => {
        expect(recordColumns('program')).toBe(PROGRAM_COLUMNS);
        expect(recordColumns('course')).toBe(COURSE_COLUMNS);
        expect(() => recordColumns('x')).toThrow();
    });
});

describe('formatAmount', () => {
    it('разряды неразрывным пробелом', () => {
        expect(formatAmount(119000)).toBe(`119${NBSP}000`);
        expect(formatAmount(0)).toBe('0');
    });
    it('копейки только когда они есть', () => {
        expect(formatAmount(98000.5)).toBe(`98${NBSP}000,50`);
        expect(formatAmount(1234.05)).toBe(`1${NBSP}234,05`);
    });
    it('нет значения - тире', () => {
        expect(formatAmount(null)).toBe('—');
        expect(formatAmount(undefined)).toBe('—');
        expect(formatAmount(Number.NaN)).toBe('—');
    });
});

describe('formatPriceRange', () => {
    it('диапазон «мин – макс ₽»', () => {
        expect(formatPriceRange(119000, 245000)).toBe(`119${NBSP}000 – 245${NBSP}000 ₽`);
    });
    it('одна цена - без диапазона', () => {
        expect(formatPriceRange(59000, 59000)).toBe(`59${NBSP}000 ₽`);
    });
    it('нет цен - тире', () => {
        expect(formatPriceRange(null, null)).toBe('—');
    });
    it('одна из границ отсутствует - показывает имеющуюся', () => {
        expect(formatPriceRange(100, null)).toBe('100 ₽');
        expect(formatPriceRange(null, 100)).toBe('100 ₽');
    });
});

describe('formatEdited', () => {
    const now = new Date(2026, 11, 3, 15, 0, 0);
    it('запись не правили: не отмечена, «—»', () => {
        expect(formatEdited({ updatedBy: null, updatedAt: null }, now)).toEqual({
            edited: false,
            by: '',
            at: '—',
        });
    });
    it('сегодня и вчера', () => {
        const today = new Date(2026, 11, 3, 14, 32).toISOString();
        const yesterday = new Date(2026, 11, 2, 18, 5).toISOString();
        expect(formatEdited({ updatedBy: 'ivanova', updatedAt: today }, now)).toEqual({
            edited: true,
            by: 'ivanova',
            at: 'сегодня, 14:32',
        });
        expect(formatEdited({ updatedBy: 'petrov', updatedAt: yesterday }, now).at).toBe(
            'вчера, 18:05',
        );
    });
    it('раньше - дата, с годом для прошлых лет', () => {
        const old = new Date(2026, 10, 9, 9, 10).toISOString();
        const older = new Date(2025, 0, 5, 9, 10).toISOString();
        expect(formatEdited({ updatedBy: 'a', updatedAt: old }, now).at).toBe('9 нояб., 09:10');
        expect(formatEdited({ updatedBy: 'a', updatedAt: older }, now).at).toBe('5 янв. 2025');
    });
    it('автор неизвестен, но отметка есть', () => {
        const at = new Date(2026, 11, 3, 14, 32).toISOString();
        expect(formatEdited({ updatedBy: null, updatedAt: at }, now)).toEqual({
            edited: true,
            by: '—',
            at: 'сегодня, 14:32',
        });
    });
    it('битая дата не ломает строку', () => {
        expect(formatEdited({ updatedBy: 'a', updatedAt: 'не дата' }, now).at).toBe('—');
    });
});

describe('экранирование', () => {
    it('escapeText заменяет служебные символы', () => {
        expect(escapeText(`<a href="x">&'</a>`)).toBe(
            '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;',
        );
        expect(escapeText(null)).toBe('');
    });
    it('textOrDash: пусто - тире, текст как есть (без разметки)', () => {
        expect(textOrDash(null)).toBe('—');
        expect(textOrDash('  ')).toBe('—');
        expect(textOrDash('<b>x</b>')).toBe('<b>x</b>');
        expect(textOrDash(5)).toBe('5');
    });
});

describe('flexWidths: гибкие колонки списка', () => {
    const bounds = {
        level: [140, 270] as [number, number],
        organisation: [140, 300] as [number, number],
    };

    it('места мало: минимумы, остальное - прокрутка', () => {
        expect(flexWidths(400, bounds)).toEqual({ title: 240, level: 140, organisation: 140 });
    });

    it('сначала название до 320, затем уровень до самой длинной подписи', () => {
        expect(flexWidths(680, bounds)).toEqual({ title: 320, level: 220, organisation: 140 });
        expect(flexWidths(730, bounds)).toEqual({ title: 320, level: 270, organisation: 140 });
    });

    it('затем название до 520, организация до своей подписи, остаток - названию', () => {
        expect(flexWidths(900, bounds)).toEqual({ title: 490, level: 270, organisation: 140 });
        expect(flexWidths(1090, bounds)).toEqual({ title: 520, level: 270, organisation: 300 });
        expect(flexWidths(1200, bounds)).toEqual({ title: 630, level: 270, organisation: 300 });
    });
});
