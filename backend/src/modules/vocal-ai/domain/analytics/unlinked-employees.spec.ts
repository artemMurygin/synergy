import { describe, expect, it } from 'vitest';
import { UnlinkedEmployees, type UnlinkedEmployee } from './unlinked-employees';

describe('UnlinkedEmployees', () => {
    it('пустой результат: isEmpty истинно', () => {
        const empty = UnlinkedEmployees.empty();
        expect(empty.employees).toEqual([]);
        expect(empty.departmentsWithoutEmailCount).toBe(0);
        expect(empty.isEmpty()).toBe(true);
    });

    it('не пуст, если есть сотрудники', () => {
        const result = UnlinkedEmployees.create({
            employees: [{ id: 'u1', name: 'Иванов Иван', reason: 'no_email' }],
            departmentsWithoutEmailCount: 0,
        });
        expect(result.isEmpty()).toBe(false);
        expect(result.employees).toEqual([{ id: 'u1', name: 'Иванов Иван', reason: 'no_email' }]);
    });

    it('не пуст, если есть активные без email в отделах', () => {
        const result = UnlinkedEmployees.create({ employees: [], departmentsWithoutEmailCount: 3 });
        expect(result.isEmpty()).toBe(false);
        expect(result.departmentsWithoutEmailCount).toBe(3);
    });

    it('неизменяем: копирует вход и замораживает данные', () => {
        const source: UnlinkedEmployee[] = [
            { id: 'u1', name: 'Иванов Иван', reason: 'email_not_in_calls' },
        ];
        const result = UnlinkedEmployees.create({
            employees: source,
            departmentsWithoutEmailCount: 0,
        });
        source.push({ id: 'u2', name: 'Петров', reason: 'no_email' });
        expect(result.employees).toHaveLength(1);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.employees)).toBe(true);
        expect(Object.isFrozen(result.employees[0])).toBe(true);
    });

    it('отрицательное или нецелое число отделов без email недопустимо', () => {
        expect(() =>
            UnlinkedEmployees.create({ employees: [], departmentsWithoutEmailCount: -1 }),
        ).toThrow();
        expect(() =>
            UnlinkedEmployees.create({ employees: [], departmentsWithoutEmailCount: 1.5 }),
        ).toThrow();
    });
});
