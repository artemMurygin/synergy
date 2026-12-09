import { Inject, Injectable } from '@nestjs/common';
import type { AccessScopeResolver } from '../../../auth/application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER } from '../../../auth/auth.tokens';
import { RecruitingAccessPort } from '../../domain/ports/recruiting-access.port';

/** Право читается у резолвера на каждый вызов: снятие роли действует сразу. */
@Injectable()
export class AccessScopeRecruitingAccess extends RecruitingAccessPort {
    constructor(@Inject(ACCESS_SCOPE_RESOLVER) private readonly resolver: AccessScopeResolver) {
        super();
    }

    async canScreen(userId: string): Promise<boolean> {
        const { permissions } = await this.resolver.effective(userId);
        return permissions.has('recruiting.screen');
    }
}
