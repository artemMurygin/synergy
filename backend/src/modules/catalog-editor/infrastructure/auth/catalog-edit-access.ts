import { Inject, Injectable } from '@nestjs/common';
import type { AccessScopeResolver } from '../../../auth/application/access-scope-resolver';
import { ACCESS_SCOPE_RESOLVER } from '../../../auth/auth.tokens';
import { CatalogEditAccessPort } from '../../domain/ports/catalog-edit-access.port';

/** Право `catalog.edit` по текущим ролям: снятая роль действует со следующего вызова. */
@Injectable()
export class CatalogEditAccess extends CatalogEditAccessPort {
    constructor(
        @Inject(ACCESS_SCOPE_RESOLVER)
        private readonly resolver: Pick<AccessScopeResolver, 'effective'>,
    ) {
        super();
    }

    async canEdit(userId: string): Promise<boolean> {
        const access = await this.resolver.effective(userId);
        return access.permissions.has('catalog.edit');
    }
}
