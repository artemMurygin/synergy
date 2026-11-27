import { Inject, Injectable } from '@nestjs/common';
import type { AccessScopeResolver } from '../../auth/application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER } from '../../auth/auth.tokens';
import type { PortalRole } from '../domain/portal-action-policy';
import { PortalActorRoles } from '../domain/ports/portal-actor-roles.port';

@Injectable()
export class AuthPortalActorRoles extends PortalActorRoles {
    constructor(
        @Inject(ACCESS_SCOPE_RESOLVER)
        private readonly resolver: Pick<AccessScopeResolver, 'effective'>,
    ) {
        super();
    }

    async systemRoles(userId: string): Promise<readonly PortalRole[]> {
        const access = await this.resolver.effective(userId);
        return access.systemRoles.filter(
            (role): role is PortalRole => role === 'admin' || role === 'developer',
        );
    }
}
