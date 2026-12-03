import { describe, expect, it } from 'vitest';
import type {
    AccessScopeResolver,
    EffectiveAccess,
} from '../../../../auth/application/access-scope-resolver';
import type { Permission } from '../../../../auth/domain/access/permission';
import { EffectivePermissions } from '../../../../auth/domain/access/effective-permissions';
import { CatalogEditAccess } from '../../../infrastructure/auth/catalog-edit-access';

function resolverWith(granted: () => Permission[]): {
    resolver: Pick<AccessScopeResolver, 'effective'>;
    calls: string[];
} {
    const calls: string[] = [];
    const resolver = {
        effective: (userId: string): Promise<EffectiveAccess> => {
            calls.push(userId);
            const raw = new Map(granted().map((p) => [p, new Set<never>()]));
            return Promise.resolve({
                permissions: EffectivePermissions.from(raw),
                systemRoles: [],
            });
        },
    };
    return { resolver, calls };
}

describe('CatalogEditAccess', () => {
    it('право catalog.edit есть - true', async () => {
        const { resolver } = resolverWith(() => ['catalog.edit']);
        expect(await new CatalogEditAccess(resolver).canEdit('u1')).toBe(true);
    });

    it('права нет (есть другие) - false', async () => {
        const { resolver } = resolverWith(() => ['transcripts.read']);
        expect(await new CatalogEditAccess(resolver).canEdit('u1')).toBe(false);
    });

    it('снятие роли действует сразу: читает права на каждый вызов', async () => {
        let current: Permission[] = ['catalog.edit'];
        const { resolver, calls } = resolverWith(() => current);
        const access = new CatalogEditAccess(resolver);

        expect(await access.canEdit('u1')).toBe(true);
        current = [];
        expect(await access.canEdit('u1')).toBe(false);
        expect(calls).toEqual(['u1', 'u1']);
    });
});
