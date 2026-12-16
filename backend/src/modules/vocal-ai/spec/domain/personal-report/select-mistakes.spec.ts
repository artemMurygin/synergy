import { describe, expect, it } from 'vitest';
import { EmployeeMistake } from '../../../domain/personal-report/employee-mistake';
import { selectMistakes } from '../../../domain/personal-report/select-mistakes';

const m = (title: string, count: number, text: string | null = null): EmployeeMistake =>
    EmployeeMistake.create({ metricId: `id-${title}`, title, count, text });

describe('EmployeeMistake', () => {
    it('отображаемый текст: формулировка или название', () => {
        expect(m('Резюме', 2).displayText).toBe('Резюме');
        expect(m('Резюме', 2, 'Не подвёл итог').displayText).toBe('Не подвёл итог');
    });

    it('частота не меньше 1', () => {
        expect(() => m('Резюме', 0)).toThrow();
    });
});

describe('selectMistakes', () => {
    it('пример спеки: 9, 6, 2, 2 -> три ошибки, «Приветствие» раньше «Резюме»', () => {
        const res = selectMistakes(
            [m('Резюме', 2), m('Выявление бюджета', 9), m('Приветствие', 2), m('Следующий шаг', 6)],
            3,
        );
        expect(res.map((x) => x.title)).toEqual([
            'Выявление бюджета',
            'Следующий шаг',
            'Приветствие',
        ]);
    });

    it('пусто -> пусто', () => {
        expect(selectMistakes([], 3)).toEqual([]);
    });

    it('не мутирует вход', () => {
        const rows = [m('Б', 1), m('А', 5)];
        selectMistakes(rows, 1);
        expect(rows.map((x) => x.title)).toEqual(['Б', 'А']);
    });
});
