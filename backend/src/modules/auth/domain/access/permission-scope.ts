/** Scopes from narrow to wide; `department` and `subordinates` are independent. */
export const PERMISSION_SCOPES = ['own', 'department', 'subordinates', 'all'] as const;

export type PermissionScope = (typeof PERMISSION_SCOPES)[number];

export function isPermissionScope(raw: unknown): raw is PermissionScope {
    return typeof raw === 'string' && (PERMISSION_SCOPES as readonly string[]).includes(raw);
}
