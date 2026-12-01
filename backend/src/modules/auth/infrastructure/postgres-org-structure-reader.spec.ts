import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { MAX_HIERARCHY_DEPTH } from '../domain/ports/hierarchy-query.port';
import { OrgStructureReader } from './org-structure-reader';
import { SlonikHierarchyQuery } from './slonik-hierarchy.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

interface NewUser {
    login: string;
    department?: string;
    last?: string;
    first?: string;
    middle?: string;
    position?: string;
    active?: boolean;
}

describe.skipIf(adminUrl === undefined)('OrgStructureReader', () => {
    const dbName = `auth_org_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let reader: OrgStructureReader;
    let hierarchy: SlonikHierarchyQuery;

    async function addUser(user: NewUser): Promise<string> {
        const id = randomUUID();
        await client.query(
            `INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, 'x', $3)`,
            [id, user.login, user.active ?? true],
        );
        await client.query(
            `INSERT INTO auth_user_profiles
                 (user_id, department_id, last_name, first_name, middle_name, position, email)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
                id,
                user.department ?? null,
                user.last ?? null,
                user.first ?? null,
                user.middle ?? null,
                user.position ?? null,
                `${user.login}@example.com`,
            ],
        );
        return id;
    }

    async function addDepartment(
        id: string,
        parentId?: string,
        headUserId?: string,
    ): Promise<void> {
        await client.query(
            `INSERT INTO auth_departments (id, name, parent_id, head_user_id) VALUES ($1, $1, $2, $3)`,
            [id, parentId ?? null, headUserId ?? null],
        );
    }

    async function setHead(departmentId: string, userId: string): Promise<void> {
        await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = $2`, [
            userId,
            departmentId,
        ]);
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
        reader = new OrgStructureReader(tx);
        hierarchy = new SlonikHierarchyQuery(tx);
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
    });

    describe('findHeadedSubtrees', () => {
        it('returns headed departments and nested ones with the isHeaded flag', async () => {
            const boss = await addUser({ login: 'boss' });
            await addDepartment('a');
            await addDepartment('a1', 'a');
            await addDepartment('a2', 'a1');
            await addDepartment('other');
            await setHead('a', boss);
            const nodes = await reader.findHeadedSubtrees(boss);
            expect(nodes).toEqual([
                { id: 'a', name: 'a', parentId: null, isHeaded: true },
                { id: 'a1', name: 'a1', parentId: 'a', isHeaded: false },
                { id: 'a2', name: 'a2', parentId: 'a1', isHeaded: false },
            ]);
        });

        it('marks a nested department headed by the same user and lists it once', async () => {
            const boss = await addUser({ login: 'boss' });
            await addDepartment('a');
            await addDepartment('b', 'a');
            await setHead('a', boss);
            await setHead('b', boss);
            const nodes = await reader.findHeadedSubtrees(boss);
            expect(nodes.map((n) => [n.id, n.isHeaded])).toEqual([
                ['a', true],
                ['b', true],
            ]);
        });

        it('is empty for a user who heads nothing', async () => {
            const user = await addUser({ login: 'u' });
            await addDepartment('a');
            expect(await reader.findHeadedSubtrees(user)).toEqual([]);
        });

        it('terminates on a cycle in the tree', async () => {
            const boss = await addUser({ login: 'boss' });
            await addDepartment('a');
            await addDepartment('b', 'a');
            await client.query(`UPDATE auth_departments SET parent_id = 'b' WHERE id = 'a'`);
            await setHead('a', boss);
            const nodes = await reader.findHeadedSubtrees(boss);
            expect(nodes.map((n) => n.id)).toEqual(['a', 'b']);
        });

        it('stops at the hierarchy depth cap', async () => {
            const boss = await addUser({ login: 'boss' });
            await addDepartment('n0');
            for (let level = 1; level <= MAX_HIERARCHY_DEPTH + 3; level += 1) {
                await addDepartment(`n${String(level)}`, `n${String(level - 1)}`);
            }
            await setHead('n0', boss);
            const nodes = await reader.findHeadedSubtrees(boss);
            expect(nodes).toHaveLength(MAX_HIERARCHY_DEPTH);
        });
    });

    describe('listActiveEmployees', () => {
        it('excludes dismissed, returns no email and the profile fields', async () => {
            await addDepartment('d1');
            await addUser({
                login: 'ivanov',
                department: 'd1',
                last: 'Иванов',
                first: 'Иван',
                middle: 'Петрович',
                position: 'Менеджер',
            });
            await addUser({ login: 'gone', department: 'd1', last: 'Уволен', active: false });
            const page = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                limit: 10,
                offset: 0,
            });
            expect(page.total).toBe(1);
            expect(
                page.employees.map(({ id, ...rest }) => ({ ...rest, hasId: id.length > 0 })),
            ).toEqual([
                {
                    hasId: true,
                    fullName: 'Иванов Иван Петрович',
                    login: 'ivanov',
                    position: 'Менеджер',
                    department: { id: 'd1', name: 'd1' },
                },
            ]);
            expect(JSON.stringify(page)).not.toContain('example.com');
        });

        it('limits to the given departments only', async () => {
            await addDepartment('d1');
            await addDepartment('d1a', 'd1');
            await addDepartment('d2');
            await addUser({ login: 'in1', department: 'd1', last: 'А' });
            await addUser({ login: 'in1a', department: 'd1a', last: 'Б' });
            await addUser({ login: 'in2', department: 'd2', last: 'В' });
            const page = await reader.listActiveEmployees({
                departmentIds: ['d1', 'd2'],
                limit: 10,
                offset: 0,
            });
            expect(page.employees.map((e) => e.login)).toEqual(['in1', 'in2']);
        });

        it('is empty without departments', async () => {
            expect(
                await reader.listActiveEmployees({ departmentIds: [], limit: 10, offset: 0 }),
            ).toEqual({ employees: [], total: 0 });
        });

        it('searches words in any order, by name and login', async () => {
            await addDepartment('d1');
            await addUser({
                login: 'ivanov',
                department: 'd1',
                last: 'Иванов',
                first: 'Иван',
                middle: 'Петрович',
            });
            await addUser({ login: 'petrov', department: 'd1', last: 'Петров', first: 'Пётр' });
            const find = async (query: string): Promise<string[]> =>
                (
                    await reader.listActiveEmployees({
                        departmentIds: ['d1'],
                        query,
                        limit: 10,
                        offset: 0,
                    })
                ).employees.map((e) => e.login);
            expect(await find('иван иванов')).toEqual(['ivanov']);
            expect(await find('  ПЕТРОВИЧ   Иванов ')).toEqual(['ivanov']);
            expect(await find('ivanov')).toEqual(['ivanov']);
            expect(await find('петров')).toEqual(['ivanov', 'petrov']);
            expect(await find('иванов сидоров')).toEqual([]);
        });

        it('treats ё and е as the same letter', async () => {
            await addDepartment('d1');
            await addUser({ login: 'p', department: 'd1', last: 'Петров', first: 'Пётр' });
            for (const query of ['Пётр', 'Петр', 'петров пётр']) {
                const page = await reader.listActiveEmployees({
                    departmentIds: ['d1'],
                    query,
                    limit: 10,
                    offset: 0,
                });
                expect(page.employees.map((e) => e.login)).toEqual(['p']);
            }
        });

        it('matches LIKE wildcards literally', async () => {
            await addDepartment('d1');
            await addUser({ login: 'plain', department: 'd1', last: 'Обычный' });
            await addUser({ login: 'odd_100%', department: 'd1', last: 'Особый' });
            const find = async (query: string): Promise<string[]> =>
                (
                    await reader.listActiveEmployees({
                        departmentIds: ['d1'],
                        query,
                        limit: 10,
                        offset: 0,
                    })
                ).employees.map((e) => e.login);
            expect(await find('%')).toEqual(['odd_100%']);
            expect(await find('_')).toEqual(['odd_100%']);
            expect(await find('o_d')).toEqual([]);
            expect(await find('\\')).toEqual([]);
        });

        it('excludes the given user', async () => {
            await addDepartment('d1');
            const me = await addUser({ login: 'me', department: 'd1', last: 'А' });
            await addUser({ login: 'mate', department: 'd1', last: 'Б' });
            const page = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                excludedUserId: me,
                limit: 10,
                offset: 0,
            });
            expect(page.employees.map((e) => e.login)).toEqual(['mate']);
            expect(page.total).toBe(1);
        });

        it('pages in a stable order with the full total', async () => {
            await addDepartment('d1');
            for (const [login, last] of [
                ['c', 'Сидоров'],
                ['a', 'Алексеев'],
                ['b', 'Борисов'],
                ['b2', 'Борисов'],
            ] as const) {
                await addUser({ login, department: 'd1', last, first: 'Иван' });
            }
            const first = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                limit: 2,
                offset: 0,
            });
            const second = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                limit: 2,
                offset: 2,
            });
            const beyond = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                limit: 2,
                offset: 10,
            });
            expect(first.employees.map((e) => e.login)).toEqual(['a', 'b']);
            expect(second.employees.map((e) => e.login)).toEqual(['b2', 'c']);
            expect([first.total, second.total, beyond.total]).toEqual([4, 4, 4]);
            expect(beyond.employees).toEqual([]);
        });

        it('falls back to the login as full name and no department', async () => {
            await addDepartment('d1');
            await addUser({ login: 'bare', department: 'd1' });
            const page = await reader.listActiveEmployees({
                departmentIds: ['d1'],
                limit: 10,
                offset: 0,
            });
            expect(page.employees[0]).toMatchObject({ fullName: 'bare', position: null });
        });
    });

    describe('findActiveMemberIds', () => {
        it('returns active members of exactly the given departments and reports unknown ones', async () => {
            await addDepartment('d1');
            await addDepartment('d1a', 'd1');
            const a = await addUser({ login: 'a', department: 'd1' });
            await addUser({ login: 'nested', department: 'd1a' });
            await addUser({ login: 'gone', department: 'd1', active: false });
            const result = await reader.findActiveMemberIds(['d1', 'ghost']);
            expect(result).toEqual({ memberIds: [a], unknownDepartmentIds: ['ghost'] });
        });

        it('keeps an empty known department out of the unknown list', async () => {
            await addDepartment('empty');
            expect(await reader.findActiveMemberIds(['empty'])).toEqual({
                memberIds: [],
                unknownDepartmentIds: [],
            });
        });

        it('is empty for no departments', async () => {
            expect(await reader.findActiveMemberIds([])).toEqual({
                memberIds: [],
                unknownDepartmentIds: [],
            });
        });
    });

    describe('58 departments', () => {
        it('agrees with HierarchyQuery.subordinatesOf for active employees', async () => {
            const boss = await addUser({ login: 'boss', last: 'Босс' });
            await addDepartment('root');
            await setHead('root', boss);
            for (let index = 1; index < 58; index += 1) {
                const parent = index <= 6 ? 'root' : `dep${String(Math.floor((index - 1) / 3))}`;
                await addDepartment(`dep${String(index)}`, parent === 'dep0' ? 'root' : parent);
            }
            await client.query(
                `UPDATE auth_user_profiles SET department_id = 'root' WHERE user_id = $1`,
                [boss],
            );
            for (let index = 0; index < 58; index += 1) {
                const department = index === 0 ? 'root' : `dep${String(index)}`;
                await addUser({
                    login: `u${String(index)}a`,
                    department,
                    last: `Фамилия${String(index).padStart(2, '0')}`,
                });
                await addUser({ login: `u${String(index)}x`, department, active: false });
            }
            const nodes = await reader.findHeadedSubtrees(boss);
            expect(nodes).toHaveLength(58);
            const page = await reader.listActiveEmployees({
                departmentIds: nodes.map((n) => n.id),
                excludedUserId: boss,
                limit: 200,
                offset: 0,
            });
            const viaHierarchy = await hierarchy.subordinatesOf(boss, MAX_HIERARCHY_DEPTH);
            const active = await client.query<{ id: string }>(
                `SELECT id::text FROM auth_users WHERE is_active AND id = ANY ($1::uuid[])`,
                [viaHierarchy],
            );
            expect(new Set(page.employees.map((e) => e.id))).toEqual(
                new Set(active.rows.map((r) => r.id)),
            );
            expect(page.total).toBe(58);
        });
    });
});
