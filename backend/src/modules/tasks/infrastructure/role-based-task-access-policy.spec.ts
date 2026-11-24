import { describe, expect, it } from 'vitest';
import { Actor } from '../domain/actor';
import { OwnerScope } from '../domain/owner-scope';
import { TaskAccessScopes, type TaskPermission } from '../domain/ports/task-access-scopes.port';
import { Task } from '../domain/task';
import { TaskTitle } from '../domain/task-title';
import { RoleBasedTaskAccessPolicy } from './role-based-task-access-policy';

class FakeScopes extends TaskAccessScopes {
    calls: [string, TaskPermission][] = [];
    constructor(private readonly scopes: Partial<Record<TaskPermission, OwnerScope>>) {
        super();
    }
    resolve(userId: string, permission: TaskPermission): Promise<OwnerScope> {
        this.calls.push([userId, permission]);
        return Promise.resolve(this.scopes[permission] ?? OwnerScope.none());
    }
}

const task = Task.create({
    id: 't1',
    title: TaskTitle.of('Отчёт'),
    creatorId: 'creator',
    initiatorId: 'initiator',
    assigneeId: 'assignee',
    watcherIds: ['watcher'],
    now: new Date('2026-01-01T00:00:00Z'),
});

const own = (id: string): OwnerScope => OwnerScope.of([id]);
const policyFor = (
    scopes: Partial<Record<TaskPermission, OwnerScope>>,
): RoleBasedTaskAccessPolicy => new RoleBasedTaskAccessPolicy(new FakeScopes(scopes));

describe('RoleBasedTaskAccessPolicy', () => {
    it.each(['creator', 'initiator', 'assignee', 'watcher'])('reads as %s', async (id) => {
        const policy = policyFor({ 'tasks.read': own(id) });
        expect(await policy.canRead(Actor.of(id), task)).toBe(true);
    });

    it('does not read a foreign task', async () => {
        const policy = policyFor({ 'tasks.read': own('stranger') });
        expect(await policy.canRead(Actor.of('stranger'), task)).toBe(false);
    });

    it.each(['creator', 'initiator', 'assignee'])('updates and deletes as %s', async (id) => {
        const policy = policyFor({ 'tasks.update': own(id), 'tasks.delete': own(id) });
        expect(await policy.canUpdate(Actor.of(id), task)).toBe(true);
        expect(await policy.canDelete(Actor.of(id), task)).toBe(true);
    });

    it('does not let a watcher update or delete', async () => {
        const policy = policyFor({
            'tasks.update': own('watcher'),
            'tasks.delete': own('watcher'),
        });
        expect(await policy.canUpdate(Actor.of('watcher'), task)).toBe(false);
        expect(await policy.canDelete(Actor.of('watcher'), task)).toBe(false);
    });

    it('denies everything without the permission (empty scope)', async () => {
        const policy = policyFor({});
        const actor = Actor.of('creator');
        expect(await policy.canRead(actor, task)).toBe(false);
        expect(await policy.canUpdate(actor, task)).toBe(false);
        expect(await policy.canDelete(actor, task)).toBe(false);
        expect(await policy.canCreate(actor)).toBe(false);
    });

    it('allows everything with the all scope', async () => {
        const policy = policyFor({
            'tasks.read': OwnerScope.all(),
            'tasks.update': OwnerScope.all(),
            'tasks.delete': OwnerScope.all(),
            'tasks.create': OwnerScope.all(),
        });
        const actor = Actor.of('stranger');
        expect(await policy.canRead(actor, task)).toBe(true);
        expect(await policy.canUpdate(actor, task)).toBe(true);
        expect(await policy.canDelete(actor, task)).toBe(true);
        expect(await policy.canCreate(actor)).toBe(true);
    });

    it('covers a task through a scope that includes one of its owners', async () => {
        const policy = policyFor({ 'tasks.read': OwnerScope.of(['assignee', 'other']) });
        expect(await policy.canRead(Actor.of('boss'), task)).toBe(true);
    });

    it('allows create with a non-empty scope', async () => {
        expect(await policyFor({ 'tasks.create': own('me') }).canCreate(Actor.of('me'))).toBe(true);
    });

    it('takes the read scope from the resolver', async () => {
        const scope = OwnerScope.of(['a', 'b']);
        expect(await policyFor({ 'tasks.read': scope }).readScope(Actor.of('me'))).toBe(scope);
    });
});
