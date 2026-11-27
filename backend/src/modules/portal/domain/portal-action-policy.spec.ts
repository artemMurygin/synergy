import { describe, expect, it } from 'vitest';
import {
    PORTAL_ACTION_ROLES,
    isAllowed,
    requiredRole,
    type PortalAction,
} from './portal-action-policy';

const ADMIN_ACTIONS: PortalAction[] = [
    'product.create',
    'product.update',
    'product.set_departments',
];
const OPEN_ACTIONS: PortalAction[] = [
    'catalog.read',
    'guide.read',
    'request.submit',
    'request.read_own',
];
const DEVELOPER_ACTIONS: PortalAction[] = [
    'archive.read',
    'agent.create',
    'agent.update',
    'agent.archive',
    'skill.create',
    'skill.update',
    'skill.change_status',
    'skill.archive',
    'guide.save',
];

describe('PORTAL_ACTION_ROLES', () => {
    it('covers all 16 actions', () => {
        expect(Object.keys(PORTAL_ACTION_ROLES)).toHaveLength(16);
    });

    it.each(ADMIN_ACTIONS)('%s requires admin', (action) => {
        expect(requiredRole(action)).toBe('admin');
    });

    it.each(DEVELOPER_ACTIONS)('%s requires developer', (action) => {
        expect(requiredRole(action)).toBe('developer');
    });

    it.each(OPEN_ACTIONS)('%s requires no role', (action) => {
        expect(requiredRole(action)).toBeNull();
    });
});

describe('isAllowed', () => {
    it.each(OPEN_ACTIONS)('allows %s without roles', (action) => {
        expect(isAllowed(action, [])).toBe(true);
    });

    it('does not let a developer without admin use product actions', () => {
        for (const action of ADMIN_ACTIONS) {
            expect(isAllowed(action, ['developer'])).toBe(false);
            expect(isAllowed(action, ['admin'])).toBe(true);
        }
    });

    it('requires the developer role for developer actions', () => {
        for (const action of DEVELOPER_ACTIONS) {
            expect(isAllowed(action, [])).toBe(false);
            expect(isAllowed(action, ['developer'])).toBe(true);
        }
    });
});
