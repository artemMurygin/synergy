import { describe, expect, it } from 'vitest';
import { FilterEcho } from './filter-echo';
import { EmployeeKey } from './employee-key.value-object';
import { OrgSnapshot, type OrgEmployee } from './org-snapshot';

const emp = (
    userId: string,
    email: string | null,
    departmentId: string | null,
    isActive = true,
): OrgEmployee => ({ userId, fullName: `ФИО ${userId}`, email, departmentId, isActive });

const snapshot = (): OrgSnapshot =>
    OrgSnapshot.create({
        departments: [
            { id: 'd1', name: 'ОП-1', headUserId: null, parentId: null },
            { id: 'd2', name: 'ОП-2', headUserId: null, parentId: null },
        ],
        employees: [
            emp('u1', 'ivanov@x.ru', 'd1'),
            emp('u2', 'petrov@x.ru', 'd1'),
            emp('u3', 'sidorov@x.ru', 'd2'),
            emp('u4', null, 'd1'),
            emp('u5', '  ', 'd1', false),
            emp('u6', null, 'd2', false),
            emp('u7', 'nodep@x.ru', null),
        ],
    });

describe('OrgSnapshot', () => {
    it('employeeEmailsOf раскрывает отделы в email сотрудников', () => {
        expect(snapshot().employeeEmailsOf(['d1']).sort()).toEqual(['ivanov@x.ru', 'petrov@x.ru']);
        expect(snapshot().employeeEmailsOf(['d1', 'd2'])).toHaveLength(3);
        expect(snapshot().employeeEmailsOf(['nope'])).toEqual([]);
    });

    it('departmentOf не учитывает регистр и возвращает null без сопоставления', () => {
        expect(snapshot().departmentOf('Ivanov@X.ru')).toEqual({
            id: 'd1',
            name: 'ОП-1',
            headUserId: null,
            parentId: null,
        });
        expect(snapshot().departmentOf('unknown@x.ru')).toBeNull();
        expect(snapshot().departmentOf('')).toBeNull();
    });

    it('нормализует ключи карты к нижнему регистру', () => {
        const org = OrgSnapshot.create({
            departments: [{ id: 'd1', name: 'ОП-1', headUserId: null, parentId: null }],
            employees: [emp('u1', '  Ivanov@X.ru ', 'd1')],
        });
        expect(org.departmentOf('ivanov@x.ru')?.id).toBe('d1');
        expect([...org.departmentByEmail.keys()]).toEqual(['ivanov@x.ru']);
    });

    it('departmentByEmail выводится из сотрудников с email и отделом', () => {
        expect([...snapshot().departmentByEmail.entries()]).toEqual([
            ['ivanov@x.ru', 'd1'],
            ['petrov@x.ru', 'd1'],
            ['sidorov@x.ru', 'd2'],
        ]);
    });

    it('findEmployee ищет по userId', () => {
        expect(snapshot().findEmployee('u4')).toMatchObject({ userId: 'u4', email: null });
        expect(snapshot().findEmployee('nope')).toBeNull();
    });

    it('employeesOf отдаёт всех сотрудников отделов, включая без email и уволенных', () => {
        expect(
            snapshot()
                .employeesOf(['d1'])
                .map((e) => e.userId),
        ).toEqual(['u1', 'u2', 'u4', 'u5']);
        expect(snapshot().employeesOf(['d1', 'd2'])).toHaveLength(6);
        expect(snapshot().employeesOf(['nope'])).toEqual([]);
    });

    it('activeWithoutEmailCount считает только активных без email', () => {
        expect(snapshot().activeWithoutEmailCount(['d1'])).toBe(1);
        expect(snapshot().activeWithoutEmailCount(['d2'])).toBe(0);
        expect(snapshot().activeWithoutEmailCount(['d1', 'd2'])).toBe(1);
        expect(snapshot().activeWithoutEmailCount([])).toBe(0);
    });

    it('isEmptyFor истинно при пустой оргструктуре', () => {
        const empty = OrgSnapshot.create({ departments: [], employees: [] });
        expect(empty.isEmptyFor([])).toBe(true);
        expect(empty.isEmptyFor([new EmployeeKey('ivanov@x.ru')])).toBe(true);
    });

    it('isEmptyFor ложно, если есть сопоставленный сотрудник', () => {
        expect(snapshot().isEmptyFor([])).toBe(false);
        expect(snapshot().isEmptyFor([new EmployeeKey('ivanov@x.ru')])).toBe(false);
    });

    it('isEmptyFor истинно, если ни один из переданных сотрудников не сопоставлен', () => {
        expect(snapshot().isEmptyFor([new EmployeeKey('name:кто-то')])).toBe(true);
    });
});

describe('FilterEcho', () => {
    it('пустой фильтр описывается как все звонки', () => {
        expect(FilterEcho.create({}).describe()).toBe('все звонки');
    });

    it('собирает читаемое описание фильтра', () => {
        const echo = FilterEcho.create({
            employees: ['Иванов Иван'],
            departments: ['ОП-1'],
            metrics: ['Приветствие'],
            tags: { anyOf: ['Теплота: Горячий'], noneOf: ['Отказ'] },
            values: ['Поле 1: Москва'],
            period: { from: '2026-01-01', to: '2026-02-01', by: 'created' },
        });
        const text = echo.describe();
        expect(text).toContain('сотрудники: Иванов Иван');
        expect(text).toContain('отделы: ОП-1');
        expect(text).toContain('метрики: Приветствие');
        expect(text).toContain('теги (любой из): Теплота: Горячий');
        expect(text).toContain('теги (исключая): Отказ');
        expect(text).toContain('значения: Поле 1: Москва');
        expect(text).toContain('период (создан): 2026-01-01 — 2026-02-01');
    });

    it('toJSON отдаёт только заполненные части', () => {
        expect(FilterEcho.create({ departments: ['ОП-1'] }).toJSON()).toEqual({
            departments: ['ОП-1'],
        });
    });
});
