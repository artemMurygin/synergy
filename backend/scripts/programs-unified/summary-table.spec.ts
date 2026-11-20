import { describe, expect, it } from 'vitest';
import { buildHeader } from './header';
import type { SheetGrid } from './sheet-merge';
import { fieldKind, fieldsOf, headerColumns, layoutOf, maxProgramNumber, programId } from './summary-table';

const grid = (...rows: string[][]): SheetGrid => ({ rows: rows.map((r) => r.map((value) => ({ value }))) });

const programs = grid(
    ['Паспорт', '', 'Форма: ПКО', '', ''],
    ['', '', 'Форма', 'База: 9', ''],
    ['ID', 'Вуз', 'Есть', 'Цена', 'Срок'],
    ['program.id', 'org.name', 'offer.pko.available', 'offer.pko.grade9.price', 'offer.pko.grade9.duration', ''],
    ['ПРГ-0002', 'Синергия', 'Да', '290 000', '2 г'],
    ['ПРГ-0050', 'МАП', '', '', ''],
    ['x', '', '', '', ''],
);

describe('headerColumns', () => {
    it('протягивает группу и подгруппу вправо, подгруппа сбрасывается на новой группе', () => {
        const columns = headerColumns(programs);
        expect(columns.map((c) => [c.column, c.id, c.group, c.subgroup])).toEqual([
            ['A', 'program.id', 'Паспорт', ''],
            ['B', 'org.name', 'Паспорт', ''],
            ['C', 'offer.pko.available', 'Форма: ПКО', 'Форма'],
            ['D', 'offer.pko.grade9.price', 'Форма: ПКО', 'База: 9'],
            ['E', 'offer.pko.grade9.duration', 'Форма: ПКО', 'База: 9'],
        ]);
    });

    it('buildHeader по восстановленной раскладке воспроизводит строки 1–4', () => {
        const { layout, dictionary } = layoutOf(headerColumns(programs));
        const { rows } = buildHeader(layout, dictionary);
        expect(rows).toEqual(programs.rows.slice(0, 4).map((r) => r.slice(0, 5).map((c) => c.value)));
    });
});

describe('fieldsOf', () => {
    it('дополняет поля шапки смыслом, типом и источником из словаря', () => {
        const dictionary = grid(
            ['ID поля'],
            ['offer.pko.grade9.price', 'D', 'X', 'Форма: ПКО', '', 'Цена', '', 'Цена 1-го года', 'деньги, ₽', '290 000', '', '', 'ЦП: СПО!H', '', 'вопрос'],
        );
        const field = fieldsOf(programs, dictionary).find((f) => f.id === 'offer.pko.grade9.price');
        expect(field).toMatchObject({ column: 'D', meaning: 'Цена 1-го года', type: 'деньги, ₽', kind: 'number', source: 'ЦП: СПО!H', questions: 'вопрос' });
    });

    it('тип поля -> вид проверки валидатора', () => {
        expect(fieldKind('деньги, ₽')).toBe('number');
        expect(fieldKind('число')).toBe('number');
        expect(fieldKind('срок («N г M мес»)')).toBe('text');
    });
});

describe('ID программ', () => {
    it('следующий свободный номер — после максимального', () => {
        expect(maxProgramNumber(programs)).toBe(50);
        expect(programId(51)).toBe('ПРГ-0051');
    });
});
