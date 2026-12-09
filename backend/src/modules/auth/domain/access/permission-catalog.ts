import { PermissionScopeInvalidError, PermissionUnknownError } from './errors';
import { isPermission, PERMISSIONS, UNSCOPED_PERMISSIONS, type Permission } from './permission';
import type { PermissionGrant } from './permission-grant';
import { isPermissionScope, PERMISSION_SCOPES, type PermissionScope } from './permission-scope';

export interface PermissionCatalogEntry {
    readonly permission: Permission;
    readonly description: string;
    readonly scoped: boolean;
    readonly scopes: readonly PermissionScope[];
}

const DESCRIPTIONS: Record<Permission, string> = {
    'tasks.read': 'Просмотр задач',
    'tasks.update': 'Изменение задач, смена статуса, вложения',
    'tasks.delete': 'Удаление задач',
    'tasks.create': 'Создание задач',
    'transcripts.read': 'Просмотр расшифровок',
    'transcripts.update': 'Изменение расшифровок и повторный запуск',
    'site_monitor.read': 'Просмотр отчётов мониторинга сайта',
    'catalog.edit': 'Просмотр и правка каталога программ и курсов',
    'recruiting.screen': 'Подбор резюме hh.ru через агента',
};

/** Closed catalog of permissions and the scopes each of them allows. */
export const PermissionCatalog = {
    permissions(): readonly Permission[] {
        return PERMISSIONS;
    },

    isScoped(permission: Permission): boolean {
        return !UNSCOPED_PERMISSIONS.includes(permission);
    },

    entries(): readonly PermissionCatalogEntry[] {
        return PERMISSIONS.map((permission) => {
            const scoped = PermissionCatalog.isScoped(permission);
            return {
                permission,
                description: DESCRIPTIONS[permission],
                scoped,
                scopes: scoped ? PERMISSION_SCOPES : [],
            };
        });
    },

    /** Validates raw input against the catalog: unknown permission or wrong scope is an error. */
    parseGrant(rawPermission: unknown, rawScope?: unknown): PermissionGrant {
        if (!isPermission(rawPermission)) {
            throw new PermissionUnknownError(String(rawPermission));
        }
        const hasScope = rawScope !== undefined && rawScope !== null;
        if (!PermissionCatalog.isScoped(rawPermission)) {
            if (hasScope) {
                throw new PermissionScopeInvalidError(
                    `Permission ${rawPermission} does not take a scope`,
                );
            }
            return { permission: rawPermission };
        }
        if (!isPermissionScope(rawScope)) {
            throw new PermissionScopeInvalidError(
                `Permission ${rawPermission} requires a valid scope`,
            );
        }
        return { permission: rawPermission, scope: rawScope };
    },
};
