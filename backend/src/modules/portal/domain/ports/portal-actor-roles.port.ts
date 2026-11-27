import type { PortalRole } from '../portal-action-policy';

export abstract class PortalActorRoles {
    /** Актуальные системные роли пользователя, относящиеся к порталу. */
    abstract systemRoles(userId: string): Promise<readonly PortalRole[]>;
}
