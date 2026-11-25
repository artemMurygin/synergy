/**
 * Замер доступа на 10k сотрудников (change roles-and-access-control, 18.3).
 *
 *   PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://user:pass@host:5433/postgres \
 *     node --import tsx scripts/access-bench/cli.ts [--users=10000] [--tasks=50000] [--runs=20]
 *
 * Создаёт временную базу, применяет миграции, засевает дерево сотрудников (ветвление 4) и задачи,
 * измеряет на боевых классах: роли → права → множество id (AccessScopeResolver), подзапрос поддерева
 * и список задач руководителя; базу удаляет. Результат печатается в консоль.
 */
import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool } from 'slonik';
import { migrate } from '../../src/database/postgres/migrator';
import { TransactionRunner } from '../../src/database/postgres/transaction-runner';
import { AccessScopeResolver } from '../../src/modules/auth/application/access-scope-resolver';
import { SlonikHierarchyQuery } from '../../src/modules/auth/infrastructure/slonik-hierarchy.query';
import { SlonikRoleRepository } from '../../src/modules/auth/infrastructure/slonik-role.repository';
import { SlonikUserRepository } from '../../src/modules/auth/infrastructure/slonik-user.repository';
import { OwnerScope } from '../../src/modules/tasks/domain/owner-scope';
import { TaskFilter } from '../../src/modules/tasks/domain/task-filter';
import { TaskSort } from '../../src/modules/tasks/domain/task-sort';
import { SlonikTaskRepository } from '../../src/modules/tasks/infrastructure/slonik-task.repository';

function arg(name: string, fallback: number): number {
    const found = process.argv.find((a) => a.startsWith(`--${name}=`));
    return found === undefined ? fallback : Number(found.split('=')[1]);
}

const USERS = arg('users', 10_000);
const TASKS = arg('tasks', 50_000);
const RUNS = arg('runs', 20);
const BRANCHING = 4;
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
if (adminUrl === undefined) throw new Error('Set PROGRAMS_ETL_TEST_ADMIN_URL');

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

async function timed(runs: number, work: () => Promise<unknown>): Promise<string> {
    await work(); // warm-up
    const samples: number[] = [];
    for (let i = 0; i < runs; i += 1) {
        const start = performance.now();
        await work();
        samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
    return `avg ${avg.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${samples[samples.length - 1].toFixed(1)} ms`;
}

async function main(): Promise<void> {
    const dbName = `access_bench_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const url = withDatabase(adminUrl ?? '', dbName);
    await migrate(url);
    const client = new Client({ connectionString: url });
    await client.connect();
    const pool = await createPool(url);
    try {
        // Users: row n sits in its own department `d<n>` headed by it; the parent of `d<n>` is
        // `d<floor((n-1)/BRANCHING)>`, row 0 is the root head, its subtree is the whole company.
        await client.query(
            `INSERT INTO auth_users (id, login, password_hash, must_change_password)
             SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'u' || n, 'x', false
             FROM generate_series(0, $1 - 1) AS n`,
            [USERS],
        );
        await client.query(
            `INSERT INTO auth_departments (id, name, parent_id, head_user_id)
             SELECT 'd' || n, 'd' || n,
                    CASE WHEN n = 0 THEN NULL ELSE 'd' || ((n - 1) / $2) END,
                    ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
             FROM generate_series(0, $1 - 1) AS n`,
            [USERS, BRANCHING],
        );
        await client.query(
            `INSERT INTO auth_user_profiles (user_id, department_id)
             SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'd' || n
             FROM generate_series(0, $1 - 1) AS n`,
            [USERS],
        );
        await client.query(
            `INSERT INTO task (title, creator_id, initiator_id, assignee_id)
             SELECT 'Задача ' || t, u.id, u.id, u.id
             FROM generate_series(1, $1) AS t
             JOIN auth_users u ON u.login = 'u' || (t % $2)`,
            [TASKS, USERS],
        );
        // Optional experiment: extra DDL (e.g. a candidate index) applied before measuring.
        if (process.env.BENCH_EXTRA_SQL !== undefined)
            await client.query(process.env.BENCH_EXTRA_SQL);
        await client.query('ANALYZE');

        const head = '00000000-0000-4000-8000-000000000000';
        // The head of a department of the root level: the subtree is the whole company.
        await client.query(
            `INSERT INTO auth_roles (id, name, name_key, description)
             VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'Руководитель', 'руководитель', '')`,
        );
        await client.query(
            `INSERT INTO auth_role_permissions (role_id, permission, scope)
             VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'tasks.read', 'subordinates')`,
        );
        await client.query(
            `INSERT INTO auth_user_roles (user_id, role_id) VALUES ($1, 'aaaaaaaa-0000-4000-8000-000000000001')`,
            [head],
        );

        const tx = new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } }));
        const hierarchy = new SlonikHierarchyQuery(tx);
        const resolver = new AccessScopeResolver(
            new SlonikUserRepository(pool, tx),
            new SlonikRoleRepository(tx),
            hierarchy,
        );
        const tasks = new SlonikTaskRepository(tx);

        const subtree = await hierarchy.subordinatesOf(head, 20);
        const scope = await resolver.resolve(head, 'tasks.read');
        const page = { limit: 20, page: 0 };
        const count = await tasks.list(
            TaskFilter.of({}),
            TaskSort.default(),
            page,
            scope.isAll ? OwnerScope.all() : OwnerScope.of(scope.userIds),
        );
        console.log(
            `users=${String(USERS)} tasks=${String(TASKS)} runs=${String(RUNS)} branching=${String(BRANCHING)}`,
        );
        console.log(
            `subtree size (capped at 5000): ${String(subtree.length)}; visible tasks: ${String(count.total)}`,
        );
        console.log(
            `subordinatesOf (recursive CTE): ${await timed(RUNS, () => hierarchy.subordinatesOf(head, 20))}`,
        );
        console.log(
            `resolve roles -> permissions -> id set: ${await timed(RUNS, () => resolver.resolve(head, 'tasks.read'))}`,
        );
        console.log(
            `GET /tasks list (resolve + page query), head: ${await timed(RUNS, async () => {
                const s = await resolver.resolve(head, 'tasks.read');
                return tasks.list(
                    TaskFilter.of({}),
                    TaskSort.default(),
                    page,
                    s.isAll ? OwnerScope.all() : OwnerScope.of(s.userIds),
                );
            })}`,
        );
        const plain = '00000000-0000-4000-8000-000000000123';
        console.log(
            `GET /tasks list, plain employee (own): ${await timed(RUNS, async () => {
                const s = await resolver.resolve(plain, 'tasks.read');
                return tasks.list(
                    TaskFilter.of({}),
                    TaskSort.default(),
                    page,
                    s.isAll ? OwnerScope.all() : OwnerScope.of(s.userIds),
                );
            })}`,
        );
    } finally {
        await pool.end();
        await client.end();
        const cleanup = new Client({ connectionString: adminUrl });
        await cleanup.connect();
        await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await cleanup.end();
    }
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
