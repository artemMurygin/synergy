import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../database/postgres/migrator';
import { TransactionRunner } from '../../database/postgres/transaction-runner';
import { AgentRunContext } from '../../shared/agent-capability';
import { GetOrgPositionUseCase } from '../auth/application/get-org-position.use-case';
import { ListDepartmentMembersUseCase } from '../auth/application/list-department-members.use-case';
import { ListOrgEmployeesUseCase } from '../auth/application/list-org-employees.use-case';
import { OrgStructureReader } from '../auth/infrastructure/org-structure-reader';
import { SlonikEmployeeQuery } from '../auth/infrastructure/slonik-employee.query';
import { silentLogger } from '../files/application/test-doubles';
import { CreateTasksFromDraftUseCase } from '../tasks/application/create-tasks-from-draft.use-case';
import { ProposeTasksUseCase } from '../tasks/application/propose-tasks.use-case';
import type { TasksReportDocument } from '../tasks/application/tasks-report-document';
import { UpdateTaskUseCase } from '../tasks/application/update-task.use-case';
import { CreateTaskUseCase } from '../tasks/application/create-task.use-case';
import { ListTasksUseCase } from '../tasks/application/list-tasks.use-case';
import { SearchPeopleTasksUseCase } from '../tasks/application/search-people-tasks.use-case';
import {
    FakeAccessPolicy,
    FakeMeetingRecordings,
    InMemoryTaskBatchDraftRepository,
    FakeUserDirectory,
    InMemoryAttachmentRepository,
    InMemoryTaskRepository,
    RecordingEventPublisher,
    SnapshotTransactionRunner,
    fakeClock,
} from '../tasks/application/test-doubles';
import { Actor } from '../tasks/domain/actor';
import { OwnerScope } from '../tasks/domain/owner-scope';
import { DepartmentMembers } from '../tasks/infrastructure/department-members';
import { createTaskTools } from '../tasks/interface/agent/task-tools';
import { OrgStructure } from './infrastructure/org-structure/org-structure';
import { createOrgStructureTools } from './interface/agent/org-structure-tools';

// Сквозной сценарий без модели: инструменты роутера по оргструктуре из PostgreSQL -> search_tasks.
// Нужна PostgreSQL: без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface Found {
    id: string;
    assignee: string | null;
}

describe.skipIf(adminUrl === undefined)('org structure flow: router tools -> search_tasks', () => {
    const dbName = `asst_org_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let orgStructure: OrgStructure;
    let members: DepartmentMembers;
    let tasks: InMemoryTaskRepository;
    let drafts: InMemoryTaskBatchDraftRepository;
    let policy: FakeAccessPolicy;
    let directory: FakeUserDirectory;
    let createTask: CreateTaskUseCase;
    let search: SearchPeopleTasksUseCase;
    let ids: Record<string, string>;

    async function addUser(login: string, department: string, last: string): Promise<string> {
        const id = randomUUID();
        await client.query(
            `INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, 'x', TRUE)`,
            [id, login],
        );
        await client.query(
            `INSERT INTO auth_user_profiles (user_id, department_id, last_name, first_name, email)
             VALUES ($1, $2, $3, 'Тест', $4)`,
            [id, department, last, `${login}@example.com`],
        );
        return id;
    }

    async function addDepartment(id: string, parentId: string | null): Promise<void> {
        await client.query(
            `INSERT INTO auth_departments (id, name, parent_id) VALUES ($1, $1, $2)`,
            [id, parentId],
        );
    }

    async function setHead(departmentId: string, userId: string | null): Promise<void> {
        await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = $2`, [
            userId,
            departmentId,
        ]);
    }

    function routerTools(userId: string): ReturnType<typeof createOrgStructureTools> {
        return createOrgStructureTools(
            orgStructure,
            AgentRunContext.create({ userId, threadId: 't' }),
        );
    }

    function taskTools(userId: string): ReturnType<typeof createTaskTools> {
        const transactions = new SnapshotTransactionRunner([tasks, drafts]);
        const attachments = new InMemoryAttachmentRepository();
        return createTaskTools(
            {
                proposeTasks: new ProposeTasksUseCase(
                    drafts,
                    directory,
                    new FakeMeetingRecordings(),
                    fakeClock,
                    transactions,
                ),
                createTasksFromDraft: new CreateTasksFromDraftUseCase(
                    drafts,
                    createTask,
                    directory,
                    Object.create(null) as TasksReportDocument,
                    silentLogger(),
                ),
                searchPeopleTasks: search,
                updateTask: new UpdateTaskUseCase(tasks, attachments, directory, policy, fakeClock),
                users: directory,
            },
            AgentRunContext.create({ userId, threadId: 't' }),
        );
    }

    async function call(
        tool: { invoke(input: never): Promise<unknown> },
        input: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
        const raw = await tool.invoke(input as never);
        return JSON.parse(raw as string) as Record<string, unknown>;
    }

    async function assigned(
        tool: Parameters<typeof call>[0],
        input: Record<string, unknown>,
    ): Promise<{ result: Record<string, unknown>; assignees: (string | null)[] }> {
        const result = await call(tool, input);
        const found = (result.tasks ?? []) as Found[];
        return { result, assignees: found.map((task) => task.assignee).sort() };
    }

    async function seedTask(
        creator: string,
        title: string,
        assignee: string | null,
    ): Promise<void> {
        await createTask.execute(Actor.of(creator), { title, assigneeId: assignee });
    }

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        const tx = new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } }));
        const reader = new OrgStructureReader(tx);
        const employees = new SlonikEmployeeQuery(tx);
        orgStructure = new OrgStructure(
            new GetOrgPositionUseCase(employees, reader),
            new ListOrgEmployeesUseCase(employees, reader),
        );
        members = new DepartmentMembers(new ListDepartmentMembersUseCase(reader));
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM auth_user_profiles');
        await client.query('UPDATE auth_departments SET parent_id = NULL, head_user_id = NULL');
        await client.query('DELETE FROM auth_departments');
        await client.query('DELETE FROM auth_users');
        // sales (boss) -> east (mid) -> east-1 (low); sales also has a sibling team
        await addDepartment('sales', null);
        await addDepartment('east', 'sales');
        await addDepartment('east-1', 'east');
        await addDepartment('other', null);
        ids = {
            boss: await addUser('boss', 'sales', 'Начальников'),
            mid: await addUser('mid', 'east', 'Средний'),
            low: await addUser('low', 'east-1', 'Нижний'),
            outsider: await addUser('outsider', 'other', 'Чужой'),
        };
        await setHead('sales', ids.boss);

        tasks = new InMemoryTaskRepository();
        drafts = new InMemoryTaskBatchDraftRepository();
        policy = new FakeAccessPolicy();
        directory = new FakeUserDirectory(
            Object.entries(ids).map(([login, id]) => ({ id, login })),
        );
        const transactions = new SnapshotTransactionRunner([tasks]);
        createTask = new CreateTaskUseCase(
            tasks,
            directory,
            fakeClock,
            transactions,
            new RecordingEventPublisher(transactions),
            policy,
        );
        search = new SearchPeopleTasksUseCase(
            members,
            new ListTasksUseCase(tasks, new InMemoryAttachmentRepository(), directory, policy),
            policy,
        );
        await seedTask(ids.boss, 'Своя задача', ids.boss);
        await seedTask(ids.boss, 'Задача среднего', ids.mid);
        await seedTask(ids.boss, 'Задача нижнего', ids.low);
        await seedTask(ids.boss, 'Задача чужого', ids.outsider);
        await seedTask(ids.mid, 'Без ответственного', null);
    });

    it('own scope: departmentIds of "my department" cover nested departments and the head himself', async () => {
        const position = await call(routerTools(ids.boss).getMyOrgStructure, {});
        const options = position.myDepartments as { departmentIds: string[] }[];
        expect(options).toHaveLength(1);
        expect(options[0].departmentIds.sort()).toEqual(['east', 'east-1', 'sales']);

        const { result, assignees } = await assigned(taskTools(ids.boss).searchTasks, {
            departmentIds: options[0].departmentIds,
        });
        expect(assignees).toEqual(['boss', 'low', 'mid']);
        expect(result.total).toBe(3);
        expect(result.partial).toBe(false);
    });

    it('subordinates scope: employees ids from list_org_employees without the head', async () => {
        const listed = await call(routerTools(ids.boss).listOrgEmployees, {
            scope: 'subordinates',
        });
        const subordinates = (listed.employees as { id: string }[]).map((e) => e.id);
        expect(subordinates.sort()).toEqual([ids.low, ids.mid].sort());

        const { assignees } = await assigned(taskTools(ids.boss).searchTasks, {
            assigneeIds: subordinates,
        });
        expect(assignees).toEqual(['low', 'mid']);

        const excluded = await assigned(taskTools(ids.boss).searchTasks, {
            departmentIds: ['sales', 'east', 'east-1'],
            excludeMe: true,
        });
        expect(excluded.assignees).toEqual(['low', 'mid']);
    });

    it('marks the result partial when the read scope does not cover every assignee', async () => {
        policy.scope = OwnerScope.of([ids.mid, ids.low]);
        const { result, assignees } = await assigned(taskTools(ids.boss).searchTasks, {
            departmentIds: ['sales', 'east', 'east-1'],
        });
        expect(assignees).toEqual(['low', 'mid']);
        expect(result.partial).toBe(true);
    });

    it('a department outside the tree is a domain error and nothing is searched', async () => {
        const { result } = await assigned(taskTools(ids.boss).searchTasks, {
            departmentIds: ['no-such-department'],
        });
        expect(typeof result.error).toBe('string');
        expect(result.tasks).toBeUndefined();
    });

    it('a head change between calls changes what the tools return', async () => {
        const before = await call(routerTools(ids.mid).getMyOrgStructure, {});
        expect(before.isHead).toBe(false);
        expect(before.subordinateCount).toBe(0);

        await setHead('sales', ids.mid);

        const bossAfter = await call(routerTools(ids.boss).getMyOrgStructure, {});
        expect(bossAfter.isHead).toBe(false);
        const midAfter = await call(routerTools(ids.mid).getMyOrgStructure, {});
        expect(midAfter.isHead).toBe(true);
        const options = midAfter.myDepartments as { departmentIds: string[] }[];
        expect(options[0].departmentIds.sort()).toEqual(['east', 'east-1', 'sales']);

        const listed = await call(routerTools(ids.mid).listOrgEmployees, { scope: 'subordinates' });
        expect((listed.employees as { id: string }[]).map((e) => e.id).sort()).toEqual(
            [ids.boss, ids.low].sort(),
        );
    });
});
