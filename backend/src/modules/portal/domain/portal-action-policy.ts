export type PortalRole = 'admin' | 'developer';

export type PortalAction =
    | 'catalog.read'
    | 'guide.read'
    | 'archive.read'
    | 'request.submit'
    | 'request.read_own'
    | 'product.create'
    | 'product.update'
    | 'product.set_departments'
    | 'agent.create'
    | 'agent.update'
    | 'agent.archive'
    | 'skill.create'
    | 'skill.update'
    | 'skill.change_status'
    | 'skill.archive'
    | 'guide.save';

export const PORTAL_ACTION_ROLES: Readonly<Record<PortalAction, PortalRole | null>> = {
    'catalog.read': null,
    'guide.read': null,
    'archive.read': 'developer',
    'request.submit': null,
    'request.read_own': null,
    'product.create': 'admin',
    'product.update': 'admin',
    'product.set_departments': 'admin',
    'agent.create': 'developer',
    'agent.update': 'developer',
    'agent.archive': 'developer',
    'skill.create': 'developer',
    'skill.update': 'developer',
    'skill.change_status': 'developer',
    'skill.archive': 'developer',
    'guide.save': 'developer',
};

export function requiredRole(action: PortalAction): PortalRole | null {
    return PORTAL_ACTION_ROLES[action];
}

export function isAllowed(action: PortalAction, roles: readonly PortalRole[]): boolean {
    const role = requiredRole(action);
    return role === null || roles.includes(role);
}
