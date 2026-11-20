import { describe, expect, it } from 'vitest';
import { buildHeader, insertFields, type DictionaryField, type LayoutColumn } from './header';

const f = (id: string, group: string, title = id, subgroup = ''): DictionaryField => ({
    id,
    group,
    title,
    subgroup,
    meaning: '',
    type: 'text',
    source: '',
    example: '',
});

describe('insertFields (D2)', () => {
    const layout: LayoutColumn[] = [
        { id: 'a1', group: 'A' },
        { id: 'a2', group: 'A' },
        { id: 'b1', group: 'B' },
    ];

    it('вставляет новую колонку в конец своей группы', () => {
        const result = insertFields(layout, [f('a3', 'A')]);
        expect(result.map((c) => c.id)).toEqual(['a1', 'a2', 'a3', 'b1']);
    });

    it('новая группа добавляется в конец, порядок новых полей сохраняется', () => {
        const result = insertFields(layout, [f('c1', 'C'), f('c2', 'C'), f('b2', 'B')]);
        expect(result.map((c) => c.id)).toEqual(['a1', 'a2', 'b1', 'b2', 'c1', 'c2']);
    });

    it('уже существующее поле не дублируется', () => {
        expect(insertFields(layout, [f('a1', 'A')])).toEqual(layout);
    });
});

describe('buildHeader (D2)', () => {
    const layout: LayoutColumn[] = [
        { id: 'a1', group: 'Группа А' },
        { id: 'a2', group: 'Группа А' },
        { id: 'b1', group: 'Группа Б' },
    ];
    const dict = [f('a1', 'Группа А', 'Один', 'Подгр'), f('a2', 'Группа А', 'Два', 'Подгр'), f('b1', 'Группа Б', 'Три')];

    it('строит строки 1-4 и объединения по горизонтали', () => {
        const { rows, merges } = buildHeader(layout, dict);
        expect(rows).toEqual([
            ['Группа А', '', 'Группа Б'],
            ['Подгр', '', ''],
            ['Один', 'Два', 'Три'],
            ['a1', 'a2', 'b1'],
        ]);
        expect(merges).toEqual([
            { row: 0, startColumn: 0, endColumn: 1 },
            { row: 1, startColumn: 0, endColumn: 1 },
        ]);
    });

    it('служебные колонки добавляются после всех групп со строкой 4 = название', () => {
        const { rows } = buildHeader(layout, dict, ['Пачка', 'Статус проверки']);
        expect(rows[3]).toEqual(['a1', 'a2', 'b1', 'Пачка', 'Статус проверки']);
        expect(rows[0].at(3)).toBe('Служебные');
        expect(rows[2].slice(3)).toEqual(['Пачка', 'Статус проверки']);
    });

    it('поле без записи в словаре - ошибка (D2: сначала словарь)', () => {
        expect(() => buildHeader([{ id: 'zz', group: 'A' }], dict)).toThrow(/zz/);
    });
});
