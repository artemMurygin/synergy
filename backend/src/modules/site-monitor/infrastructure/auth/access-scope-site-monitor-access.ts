import { Inject, Injectable } from '@nestjs/common';
import type { AccessScopeResolver } from '../../../auth/application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER } from '../../../auth/auth.tokens';
import { SiteMonitorAccessPort } from '../../domain/ports/site-monitor-access.port';

/** Право читается у резолвера на каждый вызов: снятие роли действует сразу. */
@Injectable()
export class AccessScopeSiteMonitorAccess extends SiteMonitorAccessPort {
    constructor(@Inject(ACCESS_SCOPE_RESOLVER) private readonly resolver: AccessScopeResolver) {
        super();
    }

    async canRead(userId: string): Promise<boolean> {
        const { permissions } = await this.resolver.effective(userId);
        return permissions.has('site_monitor.read');
    }
}
