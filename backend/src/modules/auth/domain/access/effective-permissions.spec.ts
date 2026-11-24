import { describe, expect, it } from 'vitest';
import { AccessRole } from './access-role';
import { EffectivePermissionsCalculator } from './effective-permissions-calculator';
import type { PermissionGrant } from './permission-grant';
import { PermissionCatalog } from './permission-catalog';
import { RoleName } from './role-name';

const NOW = new Date('2026-01-01T00:00:00Z');

function g(permission: string, scope?: string): PermissionGrant {
    return PermissionCatalog.parseGrant(permission, scope);
}

function role(name: string, grants: PermissionGrant[]): AccessRole {
    return AccessRole.create({
        id: name,
        name: RoleName.of(name),
        description: '',
        grants,
        now: NOW,
    });
}

const employee = AccessRole.restore({
    id: 'employee',
    name: RoleName.of('employee'),
    description: '',
    systemKey: 'employee',
    grants: [g('tasks.create'), g('tasks.read', 'own')],
    createdAt: NOW,
    updatedAt: NOW,
});

const calc = new EffectivePermissionsCalculator(employee);

describe('EffectivePermissionsCalculator.merge', () => {
    it('adds the employee role even without assigned roles', () => {
        const eff = calc.merge([]);
        expect(eff.has('tasks.create')).toBe(true);
        expect(eff.scopesOf('tasks.read')).toEqual(['own']);
    });

    it('absence of a permission means denial', () => {
        const eff = calc.merge([role('A', [g('tasks.read', 'own')])]);
        expect(eff.has('tasks.delete')).toBe(false);
        expect(eff.scopesOf('tasks.delete')).toEqual([]);
    });

    it('wider scope covers the narrower one across roles', () => {
        const eff = calc.merge([
            role('A', [g('tasks.read', 'own')]),
            role('B', [g('tasks.read', 'department')]),
        ]);
        expect(eff.scopesOf('tasks.read')).toEqual(['department']);
    });

    it('all covers everything', () => {
        const eff = calc.merge([
            role('A', [g('tasks.read', 'department')]),
            role('B', [g('tasks.read', 'subordinates')]),
            role('C', [g('tasks.read', 'all')]),
        ]);
        expect(eff.scopesOf('tasks.read')).toEqual(['all']);
    });

    it('department and subordinates are independent and united', () => {
        const eff = calc.merge([
            role('A', [g('tasks.read', 'department')]),
            role('B', [g('tasks.read', 'subordinates')]),
        ]);
        expect(eff.scopesOf('tasks.read')).toEqual(['department', 'subordinates']);
    });

    it('own is absorbed by department or subordinates', () => {
        const eff = calc.merge([role('A', [g('tasks.read', 'subordinates')])]);
        expect(eff.scopesOf('tasks.read')).toEqual(['subordinates']);
    });

    it('unscoped permission is present without scopes', () => {
        const eff = calc.merge([role('A', [g('tasks.create')])]);
        expect(eff.has('tasks.create')).toBe(true);
        expect(eff.scopesOf('tasks.create')).toEqual([]);
    });

    it('toGrants lists the merged permissions', () => {
        const eff = calc.merge([
            role('A', [g('tasks.read', 'subordinates'), g('tasks.update', 'own')]),
        ]);
        expect(eff.toGrants()).toEqual(
            expect.arrayContaining([
                { permission: 'tasks.create' },
                { permission: 'tasks.read', scope: 'subordinates' },
                { permission: 'tasks.update', scope: 'own' },
            ]),
        );
        expect(eff.toGrants()).toHaveLength(3);
    });

    it('does not mutate the input roles', () => {
        const a = role('A', [g('tasks.read', 'department')]);
        calc.merge([a]);
        expect(a.grants).toEqual([g('tasks.read', 'department')]);
    });
});
