import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { CreateTaskUseCase } from '../../application/create-task.use-case';
import { DeleteTaskUseCase } from '../../application/delete-task.use-case';
import { GetTaskUseCase } from '../../application/get-task.use-case';
import { ListTasksUseCase } from '../../application/list-tasks.use-case';
import {
    FakeAccessPolicy,
    FakeDepartmentMembers,
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryTaskRepository,
    RecordingEventPublisher,
    SnapshotTransactionRunner,
    fakeClock,
} from '../../application/test-doubles';
import { SearchPeopleTasksUseCase } from '../../application/search-people-tasks.use-case';
import { UpdateTaskUseCase } from '../../application/update-task.use-case';
import { Actor } from '../../domain/actor';
import { OwnerScope } from '../../domain/owner-scope';
import { TasksController } from '../http/tasks.controller';
import { type HttpFixture, startHttpFixture, USER_ID } from '../http/testing/http-fixture';
import { createTaskTools, type TaskToolsDeps } from './task-tools';

const createAgent = vi.hoisted(() => vi.fn());

vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

import { TASKS_AGENT_OFF_TOPIC_REPLY, buildTasksAgentPrompt } from './tasks-agent-prompt';
import { TASKS_AGENT_SKILLS_DIR } from './tasks-agent-skills';
import { TasksAgentCapability } from './tasks-agent.capability';

const model = { name: 'fake-model' } as unknown as BaseChatModel;
const proposeTasksExecute = vi.fn();
const deps = {
    proposeTasks: { execute: proposeTasksExecute },
    createTasksFromDraft: { execute: vi.fn() },
    searchPeopleTasks: { execute: vi.fn() },
    updateTask: { execute: vi.fn() },
    users: { findActiveByIds: vi.fn(), searchActive: vi.fn() },
    attachChatFiles: { execute: vi.fn() },
    maxFilesPerTask: 10,
} as unknown as TaskToolsDeps;
const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });
const NOW = new Date('2026-11-11T09:00:00.000Z');
const clock = { now: vi.fn(() => NOW) };

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ invoke: vi.fn() });
    clock.now.mockClear();
    clock.now.mockImplementation(() => NOW);
});

describe('TasksAgentCapability', () => {
    const capability = new TasksAgentCapability(deps, model, clock, TASKS_AGENT_SKILLS_DIR);

    it('is named tasks, forks the caller context and describes when to pick it', () => {
        expect(capability.name).toBe('tasks');
        expect(capability.mode).toBe('fork');
        expect(capability.description).toMatch(/задач/i);
        expect(capability.description.length).toBeGreaterThan(20);
    });

    it('builds an agent with exactly the six task tools', () => {
        capability.buildAgent(ctx);

        expect(createAgent).toHaveBeenCalledTimes(1);
        const options = createAgent.mock.calls[0][0] as {
            tools: { name: string }[];
            model: unknown;
        };
        expect(options.tools.map((tool) => tool.name).sort()).toEqual([
            'attach_files_to_task',
            'create_tasks',
            'find_users',
            'propose_tasks',
            'search_tasks',
            'update_task',
        ]);
        expect(options.model).toBe(model);
    });

    it('returns the agent created by createAgent', () => {
        const agent = { invoke: vi.fn() };
        createAgent.mockReturnValue(agent);

        expect(capability.buildAgent(ctx)).toBe(agent);
    });

    it('passes the checkpointer when given and omits it otherwise', () => {
        const checkpointer = {} as BaseCheckpointSaver;

        capability.buildAgent(ctx, { checkpointer });
        capability.buildAgent(ctx);

        expect((createAgent.mock.calls[0][0] as { checkpointer?: unknown }).checkpointer).toBe(
            checkpointer,
        );
        expect(createAgent.mock.calls[1][0]).not.toHaveProperty('checkpointer');
    });

    it('binds the tools to the user of the run context', async () => {
        proposeTasksExecute.mockRejectedValue(new Error('stop'));
        capability.buildAgent(ctx);
        const { tools } = createAgent.mock.calls[0][0] as {
            tools: { name: string; invoke(input: unknown): Promise<unknown> }[];
        };
        const propose = tools.find((tool) => tool.name === 'propose_tasks');

        await expect(propose?.invoke({ items: [{ title: 'X' }] })).rejects.toThrow();

        expect(proposeTasksExecute).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'u-1' }),
            expect.objectContaining({ threadId: 't-1' }),
        );
    });

    it('gives the agent no delete tools and no tool to remove or replace attachments', () => {
        capability.buildAgent(ctx);

        const { tools } = createAgent.mock.calls[0][0] as { tools: { name: string }[] };
        expect(tools.map((tool) => tool.name).join(' ')).not.toMatch(
            /delete|detach|remove|replace/i,
        );
    });

    it('uses the tasks prompt built for the current clock time as the system prompt', () => {
        capability.buildAgent(ctx);

        expect((createAgent.mock.calls[0][0] as { systemPrompt: string }).systemPrompt).toBe(
            buildTasksAgentPrompt(NOW),
        );
    });

    it('takes now from the clock on every buildAgent call', () => {
        const later = new Date('2026-11-13T20:00:00.000Z');
        clock.now.mockReturnValueOnce(NOW).mockReturnValueOnce(later);

        capability.buildAgent(ctx);
        capability.buildAgent(ctx);

        expect(clock.now).toHaveBeenCalledTimes(2);
        const prompts = createAgent.mock.calls.map(
            (call) => (call[0] as { systemPrompt: string }).systemPrompt,
        );
        expect(prompts[0]).toBe(buildTasksAgentPrompt(NOW));
        expect(prompts[1]).toBe(buildTasksAgentPrompt(later));
        expect(prompts[1]).toContain('пятница');
    });

    it('wires the skills read-only: skills middleware plus read_file and no write tools', () => {
        capability.buildAgent(ctx);

        const { middleware } = createAgent.mock.calls[0][0] as {
            middleware?: { name: string; tools?: { name: string }[] }[];
        };
        expect(middleware?.map((item) => item.name)).toEqual(
            expect.arrayContaining(['SkillsMiddleware', 'FilesystemMiddleware']),
        );
        const middlewareTools = (middleware ?? []).flatMap((item) =>
            (item.tools ?? []).map((tool) => tool.name),
        );
        expect(middlewareTools).toEqual(['read_file']);
    });
});

describe('tasks agent prompt', () => {
    const prompt = buildTasksAgentPrompt(NOW);

    it('is in Russian and forbids inventing values', () => {
        expect(prompt).toMatch(/уточн|спроси|запроси/i);
        expect(prompt).toMatch(/не придумывай/i);
    });

    it('sends task creation to the task-creation skill instead of creating right away', () => {
        expect(prompt).toContain('task-creation');
        expect(prompt).toMatch(/прежде чем создавать задачу, следуй скиллу task-creation/i);
        expect(prompt).not.toMatch(/как только есть заголовок/i);
    });

    it('creates tasks only through propose_tasks and create_tasks, never through create_task', () => {
        expect(prompt).toContain('propose_tasks');
        expect(prompt).toContain('create_tasks');
        expect(prompt).not.toMatch(/\bcreate_task\b/);
        expect(prompt).toMatch(/без (карточ|списк)[^.]*подтвержден/i);
    });

    it('allows naming another creator but keeps the run user as the initiator', () => {
        expect(prompt).toMatch(/постановщик/i);
        expect(prompt).toMatch(/от имени/i);
        expect(prompt).toMatch(/инициатор/i);
    });

    it('passes the meeting origin to propose_tasks for a list from a meeting', () => {
        expect(prompt).toMatch(/origin/);
        expect(prompt).toMatch(/встреч/i);
    });

    it('requires clarifying ambiguous tasks and users instead of choosing', () => {
        expect(prompt).toMatch(/несколько задач/i);
        expect(prompt).toMatch(/несколько пользователей/i);
        expect(prompt).toContain('search_tasks');
        expect(prompt).toContain('update_task');
        expect(prompt).toContain('find_users');
    });

    it('limits the agent to tasks and fixes the off-topic reply', () => {
        expect(prompt).toMatch(/только с задачами/i);
        expect(prompt).toContain(TASKS_AGENT_OFF_TOPIC_REPLY);
        expect(TASKS_AGENT_OFF_TOPIC_REPLY.length).toBeGreaterThan(10);
    });

    it('says that an unavailable task is reported as not found or unavailable and never guessed', () => {
        expect(prompt).toMatch(/не найдена или недоступна/i);
        expect(prompt).toMatch(/не (подсказывай|раскрывай|пересказывай)[^.]*недоступн/i);
    });

    it('declines deleting tasks and changing attachments', () => {
        expect(prompt).toMatch(/удал/i);
        expect(prompt).toMatch(/вложени/i);
        expect(prompt).toMatch(/в приложении/i);
    });

    it('requires naming the task and the change in the answer, and never claiming success on failure', () => {
        expect(prompt).toMatch(/назови задачу|называй задачу/i);
        expect(prompt).toMatch(/не сообщай, что/i);
    });
});

describe('HTTP and the agent share one access check', () => {
    const SECRET = 'Секретный бюджет';
    const OTHER = '7a1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
    let fixture: HttpFixture;
    let policy: FakeAccessPolicy;
    let tasks: InMemoryTaskRepository;
    let create: CreateTaskUseCase;
    let tools: ReturnType<typeof createTaskTools>;

    beforeAll(async () => {
        tasks = new InMemoryTaskRepository();
        policy = new FakeAccessPolicy();
        const attachments = new InMemoryAttachmentRepository();
        const directory = new FakeUserDirectory([
            { id: USER_ID, login: 'me' },
            { id: OTHER, login: 'boss' },
        ]);
        const transactions = new SnapshotTransactionRunner([tasks]);
        const events = new RecordingEventPublisher(transactions);
        create = new CreateTaskUseCase(tasks, directory, fakeClock, transactions, events, policy);
        const get = new GetTaskUseCase(tasks, attachments, directory, policy);
        const list = new ListTasksUseCase(tasks, attachments, directory, policy);
        const update = new UpdateTaskUseCase(tasks, attachments, directory, policy, fakeClock);
        fixture = await startHttpFixture({
            controllers: [TasksController],
            providers: [
                { provide: CreateTaskUseCase, useValue: create },
                { provide: GetTaskUseCase, useValue: get },
                { provide: ListTasksUseCase, useValue: list },
                { provide: UpdateTaskUseCase, useValue: update },
                { provide: DeleteTaskUseCase, useValue: { execute: vi.fn() } },
            ],
        });
        tools = createTaskTools(
            {
                proposeTasks: { execute: vi.fn() },
                createTasksFromDraft: { execute: vi.fn() },
                searchPeopleTasks: new SearchPeopleTasksUseCase(
                    new FakeDepartmentMembers(),
                    list,
                    policy,
                ),
                updateTask: update,
                users: directory,
            } as unknown as TaskToolsDeps,
            AgentRunContext.create({ userId: USER_ID, threadId: 't-e2e' }),
        );
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    let hiddenId: string;
    beforeEach(async () => {
        tasks.byId.clear();
        policy.allowed = true;
        policy.scope = OwnerScope.of([USER_ID]);
        policy.canRead.mockImplementation((actor, task) =>
            Promise.resolve(
                OwnerScope.of([actor.userId]).includes([task.creatorId, task.initiatorId]) ||
                    policy.scope.isAll,
            ),
        );
        hiddenId = (await create.execute(Actor.of(OTHER), { title: SECRET })).id;
    });

    const http = (path: string): Promise<Response> =>
        fetch(`${fixture.base}${path}`, { headers: fixture.bearer() });
    const run = async (
        tool: { invoke(input: never): Promise<unknown> },
        input: object,
    ): Promise<Record<string, unknown>> =>
        JSON.parse((await tool.invoke(input as never)) as string) as Record<string, unknown>;

    it('a task hidden from GET /tasks/{id} is hidden from the agent too', async () => {
        expect((await http(`/tasks/${hiddenId}`)).status).toBe(404);

        const found = await run(tools.searchTasks, { query: 'Секретный' });
        const changed = await run(tools.updateTask, { taskId: hiddenId, status: 'done' });

        expect(found.total).toBe(0);
        expect(changed.updated).toBe(false);
        expect(String(changed.error)).toMatch(/не найден/i);
        expect(JSON.stringify([found, changed])).not.toContain(SECRET);
    });

    it('a role change in the middle of a dialog applies to the next call', async () => {
        expect((await http(`/tasks/${hiddenId}`)).status).toBe(404);
        expect((await run(tools.searchTasks, {})).total).toBe(0);

        policy.scope = OwnerScope.all();

        expect((await http(`/tasks/${hiddenId}`)).status).toBe(200);
        const seen = await run(tools.searchTasks, {});
        expect(seen.total).toBe(1);
        expect((await run(tools.updateTask, { taskId: hiddenId, status: 'done' })).updated).toBe(
            true,
        );

        policy.scope = OwnerScope.of([USER_ID]);
        policy.updatable = false;

        expect((await http(`/tasks/${hiddenId}`)).status).toBe(404);
        expect((await run(tools.searchTasks, {})).total).toBe(0);
    });

    it('a visible task without the update right is 403 over HTTP and "unavailable" for the agent', async () => {
        const own = (await create.execute(Actor.of(USER_ID), { title: 'Моя' })).id;
        policy.updatable = false;

        const response = await fetch(`${fixture.base}/tasks/${own}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json', ...fixture.bearer() },
            body: JSON.stringify({ status: 'done' }),
        });
        const result = await run(tools.updateTask, { taskId: own, status: 'done' });

        expect(response.status).toBe(403);
        expect(result.updated).toBe(false);
        expect(String(result.error)).toMatch(/недоступн/i);
    });
});
