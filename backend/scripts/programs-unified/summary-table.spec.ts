import { describe, expect, it } from 'vitest';
import { buildHeader, SHEET_ROWS } from './header';
import type { SheetGrid } from './sheet-merge';
import { fieldKind, fieldsOf, headerColumns, layoutOf, maxProgramNumber, programId } from './summary-table';

const grid = (...rows: string[][]): SheetGrid => ({ rows: rows.map((r) => r.map((value) => ({ value }))) });

const programs = grid(
    ['programs.id', 'organizations.name', 'program_offers.available (ПКО, любая база)', '', ''],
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

    it('buildHeader по восстановленной раскладке воспроизводит строки шапки 2–5 (строка 1 — подпись схемы B)', () => {
        const { layout, dictionary } = layoutOf(headerColumns(programs));
        const { rows } = buildHeader(layout, dictionary);
        expect(rows).toEqual(programs.rows.slice(1, 5).map((r) => r.slice(0, 5).map((c) => c.value)));
    });
});

describe('строки листа', () => {
    it('строка-подпись над шапкой: шапка 2–5, ID полей в строке 5, данные с 6-й', () => {
        expect(SHEET_ROWS).toEqual({ entityRow: 1, groupRow: 2, subgroupRow: 3, titleRow: 4, idRow: 5, firstDataRow: 6 });
        // подпись схемы B в строке 1 не попадает в группу колонки
        expect(headerColumns(programs)[0]).toMatchObject({ id: 'program.id', group: 'Паспорт', title: 'ID' });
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
