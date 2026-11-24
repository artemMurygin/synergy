import { Injectable } from '@nestjs/common';
import {
    PermissionCatalog,
    type PermissionCatalogEntry,
} from '../domain/access/permission-catalog';

/** The closed permission catalog with descriptions and allowed scopes. */
@Injectable()
export class ListPermissionsUseCase {
    execute(): readonly PermissionCatalogEntry[] {
        return PermissionCatalog.entries();
    }
}
