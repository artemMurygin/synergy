import { describe, expect, it } from 'vitest';
import { PermissionScopeInvalidError, PermissionUnknownError } from './errors';
import { PermissionCatalog } from './permission-catalog';

describe('PermissionCatalog', () => {
    it('contains the closed set of permissions', () => {
        expect(PermissionCatalog.permissions()).toEqual([
            'tasks.read',
            'tasks.update',
            'tasks.delete',
            'tasks.create',
            'transcripts.read',
            'transcripts.update',
            'site_monitor.read',
            'catalog.edit',
            'recruiting.screen',
        ]);
    });

    it('marks every permission except tasks.create as scoped', () => {
        expect(PermissionCatalog.isScoped('tasks.read')).toBe(true);
        expect(PermissionCatalog.isScoped('tasks.update')).toBe(true);
        expect(PermissionCatalog.isScoped('tasks.delete')).toBe(true);
        expect(PermissionCatalog.isScoped('transcripts.read')).toBe(true);
        expect(PermissionCatalog.isScoped('transcripts.update')).toBe(true);
        expect(PermissionCatalog.isScoped('tasks.create')).toBe(false);
    });

    it('site_monitor.read has no scope', () => {
        expect(PermissionCatalog.isScoped('site_monitor.read')).toBe(false);
        const entry = PermissionCatalog.entries().find((e) => e.permission === 'site_monitor.read');
        expect(entry).toMatchObject({ scoped: false, scopes: [] });
        expect(PermissionCatalog.parseGrant('site_monitor.read')).toEqual({
            permission: 'site_monitor.read',
        });
        expect(() => PermissionCatalog.parseGrant('site_monitor.read', 'all')).toThrow(
            PermissionScopeInvalidError,
        );
    });

    it('recruiting.screen has no scope and the agreed description', () => {
        expect(PermissionCatalog.isScoped('recruiting.screen')).toBe(false);
        const entry = PermissionCatalog.entries().find((e) => e.permission === 'recruiting.screen');
        expect(entry).toMatchObject({
            scoped: false,
            scopes: [],
            description: 'Подбор резюме hh.ru через агента',
        });
        expect(PermissionCatalog.parseGrant('recruiting.screen')).toEqual({
            permission: 'recruiting.screen',
        });
        expect(() => PermissionCatalog.parseGrant('recruiting.screen', 'all')).toThrow(
            PermissionScopeInvalidError,
        );
    });

    it('catalog.edit has no scope and a description', () => {
        expect(PermissionCatalog.isScoped('catalog.edit')).toBe(false);
        const entry = PermissionCatalog.entries().find((e) => e.permission === 'catalog.edit');
        expect(entry).toMatchObject({
            scoped: false,
            scopes: [],
            description: 'Просмотр и правка каталога программ и курсов',
        });
        expect(PermissionCatalog.parseGrant('catalog.edit')).toEqual({
            permission: 'catalog.edit',
        });
        expect(() => PermissionCatalog.parseGrant('catalog.edit', 'all')).toThrow(
            PermissionScopeInvalidError,
        );
    });

    it('describes each permission with a description and allowed scopes', () => {
        const entries = PermissionCatalog.entries();
        expect(entries).toHaveLength(9);
        const read = entries.find((e) => e.permission === 'tasks.read');
        expect(read?.scoped).toBe(true);
        expect(read?.scopes).toEqual(['own', 'department', 'subordinates', 'all']);
        expect(read?.description.length).toBeGreaterThan(0);
        const create = entries.find((e) => e.permission === 'tasks.create');
        expect(create?.scoped).toBe(false);
        expect(create?.scopes).toEqual([]);
    });

    it('parses a scoped grant', () => {
        expect(PermissionCatalog.parseGrant('tasks.read', 'department')).toEqual({
            permission: 'tasks.read',
            scope: 'department',
        });
    });

    it('parses an unscoped grant without a scope key', () => {
        const grant = PermissionCatalog.parseGrant('tasks.create');
        expect(grant).toEqual({ permission: 'tasks.create' });
        expect('scope' in grant).toBe(false);
        expect(PermissionCatalog.parseGrant('tasks.create', null)).toEqual({
            permission: 'tasks.create',
        });
    });

    it('rejects an unknown permission', () => {
        expect(() => PermissionCatalog.parseGrant('tasks.export', 'own')).toThrow(
            PermissionUnknownError,
        );
        expect(() => PermissionCatalog.parseGrant(42)).toThrow(PermissionUnknownError);
    });

    it('rejects a scope on a permission without scope', () => {
        expect(() => PermissionCatalog.parseGrant('tasks.create', 'own')).toThrow(
            PermissionScopeInvalidError,
        );
    });

    it('rejects an unknown scope and a missing scope on a scoped permission', () => {
        expect(() => PermissionCatalog.parseGrant('tasks.read', 'team')).toThrow(
            PermissionScopeInvalidError,
        );
        expect(() => PermissionCatalog.parseGrant('tasks.read')).toThrow(
            PermissionScopeInvalidError,
        );
    });

    it('exposes error codes', () => {
        expect(new PermissionUnknownError('x').code).toBe('PERMISSION_UNKNOWN');
        expect(new PermissionScopeInvalidError('x').code).toBe('PERMISSION_SCOPE_INVALID');
    });
});
