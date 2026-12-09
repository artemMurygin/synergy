import { describe, expect, it } from 'vitest';
import { AccessRole } from './access-role';
import { PermissionScopeInvalidError, RoleSystemProtectedError } from './errors';
import { PermissionCatalog } from './permission-catalog';
import { RoleName } from './role-name';

const NOW = new Date('2026-01-01T00:00:00Z');
const LATER = new Date('2026-02-01T00:00:00Z');
const read = PermissionCatalog.parseGrant('tasks.read', 'department');
const create = PermissionCatalog.parseGrant('tasks.create');

function custom(): AccessRole {
    return AccessRole.create({
        id: 'r1',
        name: RoleName.of(' Руководитель '),
        description: 'desc',
        grants: [read],
        now: NOW,
    });
}

function system(key: 'admin' | 'developer' | 'employee', grants = [create]): AccessRole {
    return AccessRole.restore({
        id: `sys-${key}`,
        name: RoleName.of(key),
        description: '',
        systemKey: key,
        grants,
        createdAt: NOW,
        updatedAt: NOW,
    });
}

describe('AccessRole', () => {
    it('create makes a non-system role with grants and timestamps', () => {
        const role = custom();
        expect(role.systemKey).toBeNull();
        expect(role.isSystem).toBe(false);
        expect(role.name.value).toBe('Руководитель');
        expect(role.grants).toEqual([read]);
        expect(role.createdAt).toEqual(NOW);
        expect(role.updatedAt).toEqual(NOW);
    });

    it('may have an empty grant set', () => {
        const role = AccessRole.create({
            id: 'r2',
            name: RoleName.of('Пустая'),
            description: '',
            grants: [],
            now: NOW,
        });
        expect(role.grants).toEqual([]);
    });

    it('replaceGrants replaces the whole set', () => {
        const role = custom();
        role.replaceGrants([create], LATER);
        expect(role.grants).toEqual([create]);
        expect(role.updatedAt).toEqual(LATER);
    });

    it('replaceGrants validates grants against the catalog', () => {
        const role = custom();
        expect(() => {
            role.replaceGrants([{ permission: 'tasks.read' } as never], LATER);
        }).toThrow();
        expect(role.grants).toEqual([read]);
    });

    it('rename changes the name of a custom role', () => {
        const role = custom();
        role.rename(RoleName.of('Другое'), LATER);
        expect(role.name.value).toBe('Другое');
        expect(role.updatedAt).toEqual(LATER);
    });

    it('admin grants are the whole catalog with scope all', () => {
        const admin = system('admin', []);
        const grants = admin.grants;
        expect(grants.map((g) => g.permission)).toEqual(PermissionCatalog.permissions());
        for (const g of grants) {
            expect(g.scope).toBe(PermissionCatalog.isScoped(g.permission) ? 'all' : undefined);
        }
    });

    it('admin gets site_monitor.read without scope; developer and employee do not by default', () => {
        expect(system('admin', []).grants).toContainEqual({ permission: 'site_monitor.read' });
        for (const key of ['developer', 'employee'] as const) {
            expect(system(key).grants.map((g) => g.permission)).not.toContain('site_monitor.read');
        }
    });

    it('admin gets recruiting.screen without scope; developer and employee do not by default', () => {
        expect(system('admin', []).grants).toContainEqual({ permission: 'recruiting.screen' });
        for (const key of ['developer', 'employee'] as const) {
            expect(system(key).grants.map((g) => g.permission)).not.toContain('recruiting.screen');
        }
    });

    it('a role with site_monitor.read = all is rejected', () => {
        const role = custom();
        expect(() => {
            role.replaceGrants([{ permission: 'site_monitor.read', scope: 'all' }], LATER);
        }).toThrow(PermissionScopeInvalidError);
    });

    it('admin cannot be changed', () => {
        const admin = system('admin');
        expect(() => {
            admin.replaceGrants([create], LATER);
        }).toThrow(RoleSystemProtectedError);
    });

    it('system roles cannot be renamed or deleted', () => {
        for (const key of ['admin', 'developer', 'employee'] as const) {
            const role = system(key);
            expect(() => {
                role.rename(RoleName.of('x'), LATER);
            }).toThrow(RoleSystemProtectedError);
            expect(() => {
                role.assertDeletable();
            }).toThrow(RoleSystemProtectedError);
        }
    });

    it('developer and employee grants are editable', () => {
        for (const key of ['developer', 'employee'] as const) {
            const role = system(key);
            role.replaceGrants([read], LATER);
            expect(role.grants).toEqual([read]);
        }
    });

    it('a custom role is deletable', () => {
        expect(() => {
            custom().assertDeletable();
        }).not.toThrow();
    });

    it('error carries the code', () => {
        expect(new RoleSystemProtectedError().code).toBe('ROLE_SYSTEM_PROTECTED');
    });
});
