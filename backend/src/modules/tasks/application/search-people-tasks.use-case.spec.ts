import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Actor } from '../domain/actor';
import { TaskDepartmentNotFoundError } from '../domain/errors';
import { OwnerScope } from '../domain/owner-scope';
import { Task } from '../domain/task';
import { TaskSort } from '../domain/task-sort';
import { TaskTitle } from '../domain/task-title';
import { ListTasksUseCase } from './list-tasks.use-case';
import { SearchPeopleTasksUseCase } from './search-people-tasks.use-case';
import {
    FakeAccessPolicy,
    FakeDepartmentMembers,
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryTaskRepository,
} from './test-doubles';

const me = Actor.of('me');
const page = { limit: 20, page: 0 };
const sort = TaskSort.default();

let tasks: InMemoryTaskRepository;
let policy: FakeAccessPolicy;
let members: FakeDepartmentMembers;
let search: SearchPeopleTasksUseCase;

async function seed(id: string, assigneeId?: string): Promise<void> {
    await tasks.save(
        Task.create({
            id,
            title: TaskTitle.of(`Задача ${id}`),
            creatorId: 'boss',
            assigneeId,
            now: new Date('2026-01-01T00:00:00Z'),
        }),
    );
}

const titles = (result: { items: { title: string }[] }): string[] =>
    result.items.map((item) => item.title).sort();

beforeEach(async () => {
    tasks = new InMemoryTaskRepository();
    policy = new FakeAccessPolicy();
    members = new FakeDepartmentMembers(
        new Map([
            ['sales', ['me', 'a', 'b']],
            ['legal', ['c']],
            ['empty', []],
        ]),
    );
    search = new SearchPeopleTasksUseCase(
        members,
        new ListTasksUseCase(
            tasks,
            new InMemoryAttachmentRepository(),
            new FakeUserDirectory(),
            policy,
        ),
        policy,
    );
    await seed('t-me', 'me');
    await seed('t-a', 'a');
    await seed('t-b', 'b');
    await seed('t-c', 'c');
    await seed('t-none');
});

const run = (
    input: Parameters<SearchPeopleTasksUseCase['execute']>[1],
): ReturnType<SearchPeopleTasksUseCase['execute']> => search.execute(me, input, sort, page);

describe('SearchPeopleTasksUseCase', () => {
    it('expands departments into the tasks of their active members', async () => {
        const result = await run({
            filter: {},
            departmentIds: ['sales', 'legal'],
            excludeMe: false,
        });

        expect(titles(result)).toEqual(['Задача t-a', 'Задача t-b', 'Задача t-c', 'Задача t-me']);
        expect(result.partial).toBe(false);
    });

    it('intersects departments with explicit assignees', async () => {
        const result = await run({
            filter: {},
            departmentIds: ['sales'],
            assigneeIds: ['a', 'c'],
            excludeMe: false,
        });

        expect(titles(result)).toEqual(['Задача t-a']);
    });

    it('excludes the acting user', async () => {
        const result = await run({ filter: {}, departmentIds: ['sales'], excludeMe: true });

        expect(titles(result)).toEqual(['Задача t-a', 'Задача t-b']);
    });

    it('searches by explicit assignees only', async () => {
        const result = await run({ filter: {}, assigneeIds: ['c', 'me'], excludeMe: true });

        expect(titles(result)).toEqual(['Задача t-c']);
    });

    it('returns nothing for an empty department without listing everyone', async () => {
        const result = await run({ filter: {}, departmentIds: ['empty'], excludeMe: false });

        expect(result.items).toEqual([]);
        expect(result.total).toBe(0);
    });

    it('returns nothing when excluding the user empties the set', async () => {
        const result = await run({ filter: {}, assigneeIds: ['me'], excludeMe: true });

        expect(result.total).toBe(0);
    });

    it('returns nothing for a disjoint intersection', async () => {
        const result = await run({
            filter: {},
            departmentIds: ['legal'],
            assigneeIds: ['a'],
            excludeMe: false,
        });

        expect(result.total).toBe(0);
    });

    it('fails on an unknown department without searching', async () => {
        const listing = vi.spyOn(tasks, 'list');

        await expect(
            run({ filter: {}, departmentIds: ['sales', 'ghost'], excludeMe: false }),
        ).rejects.toBeInstanceOf(TaskDepartmentNotFoundError);
        expect(listing).not.toHaveBeenCalled();
    });

    it('keeps the other filter conditions', async () => {
        const result = await run({
            filter: { titleContains: 't-a' },
            departmentIds: ['sales'],
            excludeMe: false,
        });

        expect(titles(result)).toEqual(['Задача t-a']);
    });

    it('does not filter by people when none are given', async () => {
        const result = await run({ filter: {}, excludeMe: false });

        expect(result.total).toBe(5);
        expect(result.partial).toBe(false);
    });

    it('is partial when the read scope does not cover every assignee', async () => {
        policy.scope = OwnerScope.of(['me', 'a']);

        const result = await run({ filter: {}, departmentIds: ['sales'], excludeMe: false });

        expect(titles(result)).toEqual(['Задача t-a', 'Задача t-me']);
        expect(result.partial).toBe(true);
    });

    it('is not partial when the read scope covers every assignee', async () => {
        policy.scope = OwnerScope.of(['me', 'a', 'b', 'x']);

        const result = await run({ filter: {}, departmentIds: ['sales'], excludeMe: false });

        expect(result.partial).toBe(false);
    });

    it('is partial for an empty read scope', async () => {
        policy.scope = OwnerScope.none();

        const result = await run({ filter: {}, departmentIds: ['sales'], excludeMe: false });

        expect(result.total).toBe(0);
        expect(result.partial).toBe(true);
    });
});
