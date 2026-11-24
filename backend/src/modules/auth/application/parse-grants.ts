import { PermissionCatalog } from '../domain/access/permission-catalog';
import type { PermissionGrant } from '../domain/access/permission-grant';

/** Raw grant as it arrives from a client; validated against the catalog by `parseGrants`. */
export interface RawGrant {
    permission: string;
    scope?: string | null;
}

/** Unknown permission or a wrong scope throws; a repeated permission keeps the last grant. */
export function parseGrants(raw: readonly RawGrant[]): PermissionGrant[] {
    return raw.map((grant) => PermissionCatalog.parseGrant(grant.permission, grant.scope));
}
