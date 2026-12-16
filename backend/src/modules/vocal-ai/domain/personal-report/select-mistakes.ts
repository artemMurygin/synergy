import type { EmployeeMistake } from './employee-mistake';

/** Топ-N ошибок по частоте; при равной частоте по названию критерия. */
export const selectMistakes = (rows: readonly EmployeeMistake[], max: number): EmployeeMistake[] =>
    [...rows]
        .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'ru'))
        .slice(0, Math.max(0, max));
