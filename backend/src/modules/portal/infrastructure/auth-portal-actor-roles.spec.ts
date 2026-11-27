import { describe, expect, it } from 'vitest';
import type {
    AccessScopeResolver,
    EffectiveAccess,
} from '../../auth/application/access-scope-resolver';
import type { SystemRoleKey } from '../../auth/domain/access/access-role';
import { EffectivePermissions } from '../../auth/domain/access/effective-permissions';
import { AuthPortalActorRoles } from './auth-portal-actor-roles';

function resolverWith(roles: () => SystemRoleKey[]): {
    resolver: Pick<AccessScopeResolver, 'effective'>;
    calls: string[];
} {
    const calls: string[] = [];
    const resolver = {
        effective: (userId: string): Promise<EffectiveAccess> => {
            calls.push(userId);
            return Promise.resolve({
                permissions: EffectivePermissions.from(new Map()),
                systemRoles: roles(),
            });
        },
    };
    return { resolver, calls };
}

describe('AuthPortalActorRoles', () => {
    it('оставляет admin и developer и отбрасывает employee', async () => {
        const { resolver } = resolverWith(() => ['employee', 'admin', 'developer']);

        const roles = await new AuthPortalActorRoles(resolver).systemRoles('u1');

        expect([...roles].sort()).toEqual(['admin', 'developer']);
    });

    it('у обычного сотрудника ролей портала нет', async () => {
        const { resolver } = resolverWith(() => ['employee']);

        expect(await new AuthPortalActorRoles(resolver).systemRoles('u1')).toEqual([]);
    });

    it('читает роли при каждом вызове: снятая роль не остаётся в кэше', async () => {
        let current: SystemRoleKey[] = ['developer'];
        const { resolver, calls } = resolverWith(() => current);
        const adapter = new AuthPortalActorRoles(resolver);

        expect(await adapter.systemRoles('u1')).toEqual(['developer']);
        current = [];
        expect(await adapter.systemRoles('u1')).toEqual([]);
        expect(calls).toEqual(['u1', 'u1']);
    });
});
