import { Inject, Injectable } from '@nestjs/common';
import type { AccessScopeResolver } from '../../auth/application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER } from '../../auth/auth.tokens';
import { OwnerScope } from '../domain/owner-scope';
import { TaskAccessScopes, type TaskPermission } from '../domain/ports/task-access-scopes.port';

/** Adapter over the auth facade: the task module keeps its own scope type. */
@Injectable()
export class AuthTaskAccessScopes extends TaskAccessScopes {
    constructor(@Inject(ACCESS_SCOPE_RESOLVER) private readonly resolver: AccessScopeResolver) {
        super();
    }

    async resolve(userId: string, permission: TaskPermission): Promise<OwnerScope> {
        const scope = await this.resolver.resolve(userId, permission);
        return scope.isAll ? OwnerScope.all() : OwnerScope.of(scope.userIds);
    }
}
