import { describe, expect, it, vi } from 'vitest';
import type { AccessScopeResolver } from '../../../../auth/application/access-scope-resolver';
import { EffectivePermissions } from '../../../../auth/domain/access/effective-permissions';
import type { Permission } from '../../../../auth/domain/access/permission';
import { AccessScopeRecruitingAccess } from '../../../infrastructure/auth/access-scope-recruiting-access';

function resolverWith(granted: () => Permission[]): {
    resolver: AccessScopeResolver;
    effective: ReturnType<typeof vi.fn>;
} {
    const effective = vi.fn(async () => {
        const raw = new Map(granted().map((p) => [p, new Set<never>()]));
        return Promise.resolve({ permissions: EffectivePermissions.from(raw), systemRoles: [] });
    });
    return { resolver: { effective } as unknown as AccessScopeResolver, effective };
}

describe('AccessScopeRecruitingAccess', () => {
    it('разрешает пользователю с recruiting.screen', async () => {
        const { resolver, effective } = resolverWith(() => ['recruiting.screen']);
        await expect(new AccessScopeRecruitingAccess(resolver).canScreen('u1')).resolves.toBe(true);
        expect(effective).toHaveBeenCalledWith('u1');
    });

    it('отказывает без права', async () => {
        const { resolver } = resolverWith(() => []);
        await expect(new AccessScopeRecruitingAccess(resolver).canScreen('u1')).resolves.toBe(
            false,
        );
    });

    it('видит снятие права между двумя вызовами (без кэша)', async () => {
        let granted: Permission[] = ['recruiting.screen'];
        const { resolver, effective } = resolverWith(() => granted);
        const access = new AccessScopeRecruitingAccess(resolver);
        await expect(access.canScreen('u1')).resolves.toBe(true);
        granted = [];
        await expect(access.canScreen('u1')).resolves.toBe(false);
        expect(effective).toHaveBeenCalledTimes(2);
    });
});
