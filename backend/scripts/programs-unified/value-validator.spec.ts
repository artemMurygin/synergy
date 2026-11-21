import { describe, expect, it } from 'vitest';
import { validateValues, type ExtractedValue, type ValidationContext } from './value-validator';

const cells: Record<string, string> = {
    'ЦП!СПО!H7': '400 000/ 345 000\n3 г 10 мес',
    'ЦП!СПО!C7': 'Лечебное дело\n31.02.01',
    'ЦП!СПО!B3': 'МЕДИЦИНСКИЙ ФАКУЛЬТЕТ м. Нагатинская',
    'ЦП!СПО!C9': 'Логин: demo, пароль: 12345',
    'ЦП!МБ БАК!K36': 'просто текст',
    'ЦП!МБ БАК!K37': 'оплата https://pay.example.com/x/123',
};
const ctx: ValidationContext = {
    cellText: (ref) => cells[ref],
    headerRefs: new Set(['ЦП!СПО!B3']),
};
const v = (over: Partial<ExtractedValue>): ExtractedValue => ({
    programId: 'ПРГ-0001', field: 'offer.pko.grade9.price_first_year', kind: 'number',
    value: '400000', source: 'ЦП!СПО!H7', method: 'разобрано', ...over,
});

describe('validateValues: число целиком', () => {
    it.each(['40', '4000', '345', '0003', '3450003', '40000'])('отклоняет %s как часть другого числа', (value) => {
        const r = validateValues([v({ value })], ctx);
        expect(r.rejected[0]).toMatchObject({ code: 'number-not-in-cell' });
    });

    it('принимает оба числа из ячейки и «3», «10» как отдельные', () => {
        for (const value of ['400 000', '345000', '3', '10']) {
            expect(validateValues([v({ value })], ctx).passed).toHaveLength(1);
        }
    });
});

describe('validateValues', () => {
    it('пропускает число, цифры которого есть в ячейке', () => {
        const r = validateValues([v({})], ctx);
        expect(r.passed).toHaveLength(1);
        expect(r.rejected).toHaveLength(0);
    });

    it('отклоняет число, которого нет в ячейке', () => {
        const r = validateValues([v({ value: '999000' })], ctx);
        expect(r.rejected[0]).toMatchObject({ code: 'number-not-in-cell' });
    });

    it('текст: подстрока после нормализации пробелов и переносов', () => {
        const ok = validateValues([v({ kind: 'text', value: 'Лечебное  дело 31.02.01', source: 'ЦП!СПО!C7', method: 'скопировано' })], ctx);
        expect(ok.passed).toHaveLength(1);
        const bad = validateValues([v({ kind: 'text', value: 'Стоматология', source: 'ЦП!СПО!C7', method: 'скопировано' })], ctx);
        expect(bad.rejected[0].code).toBe('text-not-in-cell');
    });

    it('отклоняет значение без ячейки-источника', () => {
        const r = validateValues([v({ source: 'ЦП!СПО!Z99' })], ctx);
        expect(r.rejected[0].code).toBe('source-not-found');
    });

    it('протянуто: источник должен быть заголовком факультета/блока', () => {
        const ok = validateValues([v({ kind: 'text', value: 'МЕДИЦИНСКИЙ ФАКУЛЬТЕТ', source: 'ЦП!СПО!B3', method: 'протянуто' })], ctx);
        expect(ok.passed).toHaveLength(1);
        const bad = validateValues([v({ kind: 'text', value: 'Лечебное дело', source: 'ЦП!СПО!C7', method: 'протянуто' })], ctx);
        expect(bad.rejected[0].code).toBe('not-header-source');
    });

    it('выведено: нужно примечание, значение всегда уходит эксперту', () => {
        const noNote = validateValues([v({ method: 'выведено', value: '5' })], ctx);
        expect(noNote.rejected[0].code).toBe('derived-without-note');
        const ok = validateValues([v({ method: 'выведено', value: '5', note: 'сумма двух цен' })], ctx);
        expect(ok.passed[0].expertReview).toBe(true);
    });

    it('не пропускает секреты: чёрный список ячеек', () => {
        const r = validateValues([v({ kind: 'text', value: 'просто текст', source: 'ЦП!МБ БАК!K36', method: 'скопировано' })], ctx);
        expect(r.rejected[0].code).toBe('secret-blacklisted-cell');
    });

    it('не пропускает секреты: шаблоны логина/пароля и платёжных ссылок', () => {
        const login = validateValues([v({ kind: 'text', value: 'Логин: demo, пароль: 12345', source: 'ЦП!СПО!C9', method: 'скопировано' })], ctx);
        expect(login.rejected[0].code).toBe('secret-pattern');
        const pay = validateValues([v({ kind: 'text', value: 'оплата https://pay.example.com/x/123', source: 'ЦП!МБ БАК!K37', method: 'скопировано' })], ctx);
        expect(pay.rejected[0].code).toBe('secret-pattern');
    });

    it('проверяет секреты и у «выведено»', () => {
        const r = validateValues([v({ method: 'выведено', kind: 'text', value: 'пароль: 1', note: 'x' })], ctx);
        expect(r.rejected[0].code).toBe('secret-pattern');
    });
});

describe('validateValues: узкие пробелы в разрядах', () => {
    it.each(['290 000', '290 000'])('склеивает разряды через U+202F и U+2009: %j', (cell) => {
        const local: ValidationContext = { cellText: () => cell, headerRefs: new Set() };
        expect(validateValues([v({ value: '290000' })], local).passed).toHaveLength(1);
    });
});

describe('validateValues: сроки в каноне (решения пользователя 21.11)', () => {
    const durationCells: Record<string, string> = { 'ЦП!БАК/СПЦ!S115': '4,6', 'ЦП!СПО!H7': '400 000/ 345 000\n3 г 10 мес', 'ЦП!МАП!E9': '5 лет' };
    const dctx: ValidationContext = { cellText: (ref) => durationCells[ref], headerRefs: new Set() };
    const d = (over: Partial<ExtractedValue>): ExtractedValue => v({ field: 'offer.distance.grade11.duration', kind: 'text', ...over });

    it('срок в каноне подтверждается ячейкой в любом написании; не в каноне — отказ', () => {
        const r = validateValues(
            [
                d({ value: '4 г 6 мес', source: 'ЦП!БАК/СПЦ!S115' }),
                d({ value: '3 г 10 мес', source: 'ЦП!СПО!H7' }),
                d({ value: '5 г', source: 'ЦП!МАП!E9' }),
                d({ value: '5 лет', source: 'ЦП!МАП!E9' }),
                d({ value: '4 г', source: 'ЦП!МАП!E9' }),
            ],
            dctx,
        );
        expect(r.passed.map((p) => p.item.value)).toEqual(['4 г 6 мес', '3 г 10 мес', '5 г']);
        expect(r.rejected.map((x) => [x.item.value, x.code])).toEqual([
            ['5 лет', 'duration-not-canonical'],
            ['4 г', 'text-not-in-cell'],
        ]);
    });
});
