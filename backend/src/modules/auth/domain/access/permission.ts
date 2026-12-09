/** Closed set of permissions: "resource.action". Extended by adding new pairs. */
export const PERMISSIONS = [
    'tasks.read',
    'tasks.update',
    'tasks.delete',
    'tasks.create',
    'transcripts.read',
    'transcripts.update',
    'site_monitor.read',
    'catalog.edit',
    'recruiting.screen',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Permissions that carry no scope (apply to the user as a whole). */
export const UNSCOPED_PERMISSIONS: readonly Permission[] = [
    'tasks.create',
    'site_monitor.read',
    'catalog.edit',
    'recruiting.screen',
];

export function isPermission(raw: unknown): raw is Permission {
    return typeof raw === 'string' && (PERMISSIONS as readonly string[]).includes(raw);
}
