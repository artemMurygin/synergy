import { describe, expect, it, vi } from 'vitest';
import type { AccessScopeResolver } from '../../../auth/application/access-scope-resolver';
import { EffectivePermissions } from '../../../auth/domain/access/effective-permissions';
import type { Permission } from '../../../auth/domain/access/permission';
import { AccessScopeSiteMonitorAccess } from './access-scope-site-monitor-access';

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

describe('AccessScopeSiteMonitorAccess', () => {
    it('allows a user who holds site_monitor.read', async () => {
        const { resolver, effective } = resolverWith(() => ['site_monitor.read']);
        await expect(new AccessScopeSiteMonitorAccess(resolver).canRead('u1')).resolves.toBe(true);
        expect(effective).toHaveBeenCalledWith('u1');
    });

    it('denies a user without the right', async () => {
        const { resolver } = resolverWith(() => []);
        await expect(new AccessScopeSiteMonitorAccess(resolver).canRead('u1')).resolves.toBe(false);
    });

    it('sees a role revoked between two calls', async () => {
        let granted: Permission[] = ['site_monitor.read'];
        const { resolver } = resolverWith(() => granted);
        const access = new AccessScopeSiteMonitorAccess(resolver);
        await expect(access.canRead('u1')).resolves.toBe(true);
        granted = [];
        await expect(access.canRead('u1')).resolves.toBe(false);
    });
});
