import type { Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { ROLES } from '../../../auth/interface/http/decorators';
import { PORTAL_ACTION_ROLES, type PortalAction } from '../../domain/portal-action-policy';
import { CatalogController } from './catalog.controller';
import { GuidesController } from './guides.controller';
import { RequestsController } from './requests.controller';
import { SkillsController } from './skills.controller';

interface RouteAction {
    route: string;
    controller: Type<object>;
    handler: string;
    action: PortalAction;
}

const route = (
    name: string,
    controller: Type<object>,
    handler: string,
    action: PortalAction,
): RouteAction => ({ route: name, controller, handler, action });

/** Маршрут -> действие политики; маршруты без действия (очередь, баги, комментарии) не входят. */
const ROUTES: readonly RouteAction[] = [
    route('GET /portal/catalog', CatalogController, 'catalog', 'catalog.read'),
    route('GET /portal/archive', CatalogController, 'archive', 'archive.read'),
    route('POST /portal/agents/:id/archive', CatalogController, 'archiveOne', 'agent.archive'),
    route('POST /portal/agents/:id/restore', CatalogController, 'restore', 'agent.archive'),
    route(
        'PUT /portal/products/:id/departments',
        CatalogController,
        'setDepartments',
        'product.set_departments',
    ),
    route('POST /portal/products', CatalogController, 'createOneProduct', 'product.create'),
    route('PATCH /portal/products/:id', CatalogController, 'renameProduct', 'product.update'),
    route('POST /portal/agents', CatalogController, 'createOneAgent', 'agent.create'),
    route('PATCH /portal/agents/:id', CatalogController, 'updateOneAgent', 'agent.update'),
    route('POST /portal/skills', SkillsController, 'create', 'skill.create'),
    route('PATCH /portal/skills/:id', SkillsController, 'update', 'skill.update'),
    route(
        'POST /portal/skills/:id/status',
        SkillsController,
        'changeStatus',
        'skill.change_status',
    ),
    route('POST /portal/skills/:id/archive', SkillsController, 'archive', 'skill.archive'),
    route('POST /portal/skills/:id/restore', SkillsController, 'restore', 'skill.archive'),
    route('GET /portal/agents/:id/guide', GuidesController, 'read', 'guide.read'),
    route('PUT /portal/agents/:id/guide', GuidesController, 'write', 'guide.save'),
    route('POST /portal/requests', RequestsController, 'submit', 'request.submit'),
    route('GET /portal/requests/my', RequestsController, 'listMine', 'request.read_own'),
    route('GET /portal/requests/:id', RequestsController, 'get', 'request.read_own'),
];

const reflector = new Reflector();

function declaredRole(entry: RouteAction): string | null {
    const handler: unknown = Reflect.get(entry.controller.prototype, entry.handler);
    if (typeof handler !== 'function') {
        throw new Error(`${entry.route}: handler ${entry.handler} not found`);
    }
    const roles = reflector.getAllAndOverride<string[] | undefined>(ROLES, [
        handler,
        entry.controller,
    ]);
    return roles === undefined || roles.length === 0 ? null : roles.join(',');
}

describe('@Roles of portal routes match PORTAL_ACTION_ROLES', () => {
    it.each(ROUTES.map((entry) => [entry.route, entry] as const))('%s', (_name, entry) => {
        expect(declaredRole(entry), `${entry.route} (${entry.action})`).toBe(
            PORTAL_ACTION_ROLES[entry.action],
        );
    });

    it('covers every action of the policy table', () => {
        const covered = new Set(ROUTES.map((entry) => entry.action));
        expect([...covered].sort()).toEqual(Object.keys(PORTAL_ACTION_ROLES).sort());
    });
});
