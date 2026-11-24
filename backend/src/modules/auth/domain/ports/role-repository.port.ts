import type { AccessRole } from '../access/access-role';

export abstract class RoleRepository {
    /** Inserts or updates the role; its grants are replaced as a whole. */
    abstract save(role: AccessRole): Promise<void>;
    abstract findById(id: string): Promise<AccessRole | null>;
    /** Roles that exist among the given ids; unknown ids are skipped. */
    abstract findByIds(ids: readonly string[]): Promise<AccessRole[]>;
    /** `nameKey` is `RoleName.key` (trim + lower case). */
    abstract findByNameKey(nameKey: string): Promise<AccessRole | null>;
    /** Deletes the role with its grants. Fails while the role is assigned. */
    abstract delete(id: string): Promise<void>;
}
