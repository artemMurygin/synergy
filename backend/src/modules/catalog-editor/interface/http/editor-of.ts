import { UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../auth/interface/http/decorators';
import type { CatalogEditor } from '../../domain/catalog-editor';

/** Автор правки из токена; право `catalog.edit` проверяет use case. */
export function editorOf(user: AuthenticatedUser | undefined): CatalogEditor {
    if (user === undefined) throw new UnauthorizedException();
    return { userId: user.id };
}
