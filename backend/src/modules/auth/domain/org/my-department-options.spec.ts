import { describe, expect, it } from 'vitest';
import { MyDepartmentOptions } from './my-department-options';
import type { OrgDepartmentNode } from './org-structure-view';

function node(
    id: string,
    parentId: string | null,
    isHeaded: boolean,
    name: string = id,
): OrgDepartmentNode {
    return { id, name, parentId, isHeaded };
}

describe('MyDepartmentOptions', () => {
    it('takes the headed root with its nested departments as one option', () => {
        const options = MyDepartmentOptions.of(
            [node('cc2', null, true, 'КЦ 2'), node('s6', 'cc2', false, 'Продажи 6')],
            { id: 'other', name: 'Другой' },
        );
        expect(options.isHead).toBe(true);
        expect(options.options).toEqual([
            {
                departmentId: 'cc2',
                name: 'КЦ 2',
                departmentIds: ['cc2', 's6'],
                departmentNames: ['КЦ 2', 'Продажи 6'],
            },
        ]);
    });

    it('does not make a variant of a department nested in another headed one', () => {
        const options = MyDepartmentOptions.of(
            [node('a', null, true), node('b', 'a', true), node('c', 'b', true)],
            null,
        );
        expect(options.options.map((o) => o.departmentId)).toEqual(['a']);
        expect(options.options[0]?.departmentIds).toEqual(['a', 'b', 'c']);
    });

    it('does not make a variant of a department nested through an unheaded one', () => {
        const options = MyDepartmentOptions.of(
            [node('a', null, true), node('mid', 'a', false), node('b', 'mid', true)],
            null,
        );
        expect(options.options.map((o) => o.departmentId)).toEqual(['a']);
        expect(options.options[0]?.departmentIds).toEqual(['a', 'mid', 'b']);
    });

    it('keeps several unrelated headed roots as separate variants', () => {
        const options = MyDepartmentOptions.of(
            [node('b', null, true, 'Б'), node('a', null, true, 'А'), node('a1', 'a', false)],
            null,
        );
        expect(options.options.map((o) => o.departmentId)).toEqual(['a', 'b']);
        expect(options.options[0]?.departmentIds).toEqual(['a', 'a1']);
    });

    it('falls back to the own department without nested ones for a non-head', () => {
        const options = MyDepartmentOptions.of([], { id: 'own', name: 'Свой' });
        expect(options.isHead).toBe(false);
        expect(options.options).toEqual([
            {
                departmentId: 'own',
                name: 'Свой',
                departmentIds: ['own'],
                departmentNames: ['Свой'],
            },
        ]);
    });

    it('is empty without headed departments and without own department', () => {
        const options = MyDepartmentOptions.of([], null);
        expect(options.isHead).toBe(false);
        expect(options.options).toEqual([]);
    });

    it('survives a cycle and loses no department', () => {
        const options = MyDepartmentOptions.of(
            [node('a', 'c', true), node('b', 'a', true), node('c', 'b', false)],
            null,
        );
        expect(options.options).toHaveLength(1);
        expect(new Set(options.options[0]?.departmentIds)).toEqual(new Set(['a', 'b', 'c']));
    });
});
