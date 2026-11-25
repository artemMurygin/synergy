import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { User } from '../domain/user';
import { SlonikHierarchyQuery } from './slonik-hierarchy.query';
import { SlonikUserRepository } from './slonik-user.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-01-01T00:00:00.000Z');

describe.skipIf(adminUrl === undefined)('SlonikHierarchyQuery', () => {
    const dbName = `auth_hier_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let users: SlonikUserRepository;
    let query: SlonikHierarchyQuery;

    async function addUser(
        login: string,
        options: { departmentId?: string; active?: boolean } = {},
    ): Promise<string> {
        const user = User.createWithTemporaryPassword({
            id: randomUUID(),
            login: Login.of(login),
            passwordHash: PasswordHash.of('$argon2id$fake'),
            now: T0,
        });
        await users.save(user);
        if (options.active === false) await users.setActive(user.id, false);
        await client.query(
            `INSERT INTO auth_user_profiles (user_id, department_id) VALUES ($1, $2)`,
            [user.id, options.departmentId ?? null],
        );
        return user.id;
    }

    async function addDepartment(
        id: string,
        parentId?: string,
        headUserId?: string,
    ): Promise<void> {
        await client.query(
            `INSERT INTO auth_departments (id, name, parent_id, head_user_id)
             VALUES ($1, $1, $2, $3)`,
            [id, parentId ?? null, headUserId ?? null],
        );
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
        users = new SlonikUserRepository(pool, tx);
        query = new SlonikHierarchyQuery(tx);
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
        await client.query('UPDATE auth_departments SET parent_id = NULL');
        await client.query('DELETE FROM auth_departments');
        await client.query('DELETE FROM auth_users');
        await addDepartment('d1');
        await addDepartment('d2');
    });

    describe('subordinatesOf', () => {
        it('returns the whole subtree of the headed department, without the head', async () => {
            const boss = await addUser('boss', { departmentId: 'd1' });
            const mate = await addUser('mate', { departmentId: 'd1' });
            await addDepartment('d1a', 'd1');
            const child = await addUser('child', { departmentId: 'd1a' });
            const other = await addUser('other', { departmentId: 'd2' });
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                boss,
            ]);
            const result = await query.subordinatesOf(boss, 20);
            expect(new Set(result)).toEqual(new Set([mate, child]));
            expect(result).not.toContain(other);
            expect(result).not.toContain(boss);
        });

        it('unites subtrees of two departments in different branches', async () => {
            const boss = await addUser('boss', { departmentId: 'd1' });
            const a = await addUser('a', { departmentId: 'd1' });
            const b = await addUser('b', { departmentId: 'd2' });
            await addUser('stranger');
            await client.query(
                `UPDATE auth_departments SET head_user_id = $1 WHERE id IN ('d1', 'd2')`,
                [boss],
            );
            expect(new Set(await query.subordinatesOf(boss, 20))).toEqual(new Set([a, b]));
        });

        it('walks three levels and includes the head of a nested department', async () => {
            const top = await addUser('top', { departmentId: 'd1' });
            await addDepartment('l2', 'd1');
            await addDepartment('l3', 'l2');
            const lead = await addUser('lead', { departmentId: 'l2' });
            const worker = await addUser('worker', { departmentId: 'l3' });
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                top,
            ]);
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'l2'`, [
                lead,
            ]);
            expect(new Set(await query.subordinatesOf(top, 20))).toEqual(new Set([lead, worker]));
            expect(await query.subordinatesOf(lead, 20)).toEqual([worker]);
        });

        it('is empty for a user who heads no department', async () => {
            const lonely = await addUser('lonely', { departmentId: 'd1' });
            await addUser('mate', { departmentId: 'd1' });
            expect(await query.subordinatesOf(lonely, 20)).toEqual([]);
        });

        it('stops at maxDepth', async () => {
            const a = await addUser('a', { departmentId: 'd1' });
            await addDepartment('l2', 'd1');
            await addDepartment('l3', 'l2');
            const b = await addUser('b', { departmentId: 'd1' });
            const c = await addUser('c', { departmentId: 'l2' });
            await addUser('d', { departmentId: 'l3' });
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                a,
            ]);
            expect(new Set(await query.subordinatesOf(a, 2))).toEqual(new Set([b, c]));
        });

        it('includes dismissed subordinates', async () => {
            const boss = await addUser('boss', { departmentId: 'd1' });
            const gone = await addUser('gone', { departmentId: 'd1', active: false });
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                boss,
            ]);
            expect(await query.subordinatesOf(boss, 20)).toEqual([gone]);
        });

        it('terminates on a cycle in the department tree and returns each user once', async () => {
            const a = await addUser('a', { departmentId: 'd1' });
            const b = await addUser('b', { departmentId: 'd2' });
            await client.query(`UPDATE auth_departments SET parent_id = 'd2' WHERE id = 'd1'`);
            await client.query(`UPDATE auth_departments SET parent_id = 'd1' WHERE id = 'd2'`);
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                a,
            ]);
            expect(await query.subordinatesOf(a, 20)).toEqual([b]);
        });

        it('caps the result at 5000 ids', async () => {
            const boss = await addUser('boss', { departmentId: 'd1' });
            await client.query(`UPDATE auth_departments SET head_user_id = $1 WHERE id = 'd1'`, [
                boss,
            ]);
            await client.query(
                `INSERT INTO auth_users (login, password_hash)
                 SELECT 'bulk' || g, 'x' FROM generate_series(1, 5100) g`,
            );
            await client.query(
                `INSERT INTO auth_user_profiles (user_id, department_id)
                 SELECT id, 'd1' FROM auth_users WHERE login LIKE 'bulk%'`,
            );
            expect(await query.subordinatesOf(boss, 20)).toHaveLength(5000);
        }, 30_000);
    });

    describe('departmentMembers', () => {
        it('returns active members of the same department without the user', async () => {
            const me = await addUser('me', { departmentId: 'd1' });
            const mate = await addUser('mate', { departmentId: 'd1' });
            await addUser('gone', { departmentId: 'd1', active: false });
            await addUser('stranger', { departmentId: 'd2' });
            expect(await query.departmentMembers(me)).toEqual([mate]);
        });

        it('is empty for a user without a department or a profile', async () => {
            const nobody = await addUser('nobody');
            await addUser('x', { departmentId: 'd1' });
            expect(await query.departmentMembers(nobody)).toEqual([]);
            expect(await query.departmentMembers(randomUUID())).toEqual([]);
        });
    });
});
