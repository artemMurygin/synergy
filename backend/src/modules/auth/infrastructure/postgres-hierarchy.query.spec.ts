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
        options: { managerId?: string; departmentId?: string; active?: boolean } = {},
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
            `INSERT INTO auth_user_profiles (user_id, department_id, manager_id)
             VALUES ($1, $2, $3)`,
            [user.id, options.departmentId ?? null, options.managerId ?? null],
        );
        return user.id;
    }

    async function setManager(userId: string, managerId: string): Promise<void> {
        await client.query('UPDATE auth_user_profiles SET manager_id = $2 WHERE user_id = $1', [
            userId,
            managerId,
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
        users = new SlonikUserRepository(pool, tx);
        query = new SlonikHierarchyQuery(tx);
        await client.query(
            `INSERT INTO auth_departments (id, name) VALUES ('d1', 'Отдел 1'), ('d2', 'Отдел 2')`,
        );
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
        await client.query('DELETE FROM auth_users');
    });

    describe('subordinatesOf', () => {
        it('returns direct and transitive subordinates without the user himself', async () => {
            const boss = await addUser('boss');
            const mid = await addUser('mid', { managerId: boss });
            const low = await addUser('low', { managerId: mid });
            const other = await addUser('other');
            const result = await query.subordinatesOf(boss, 20);
            expect(new Set(result)).toEqual(new Set([mid, low]));
            expect(result).not.toContain(other);
            expect(result).not.toContain(boss);
        });

        it('is empty for a user without subordinates', async () => {
            const lonely = await addUser('lonely');
            expect(await query.subordinatesOf(lonely, 20)).toEqual([]);
        });

        it('stops at maxDepth', async () => {
            const a = await addUser('a');
            const b = await addUser('b', { managerId: a });
            const c = await addUser('c', { managerId: b });
            await addUser('d', { managerId: c });
            expect(new Set(await query.subordinatesOf(a, 2))).toEqual(new Set([b, c]));
        });

        it('includes dismissed subordinates', async () => {
            const boss = await addUser('boss');
            const gone = await addUser('gone', { managerId: boss, active: false });
            expect(await query.subordinatesOf(boss, 20)).toEqual([gone]);
        });

        it('terminates on a cycle in the data and returns each user once', async () => {
            const a = await addUser('a');
            const b = await addUser('b', { managerId: a });
            await setManager(a, b);
            const result = await query.subordinatesOf(a, 20);
            expect(result).toEqual([b]);
        });

        it('caps the result at 5000 ids', async () => {
            const boss = await addUser('boss');
            await client.query(
                `INSERT INTO auth_users (login, password_hash)
                 SELECT 'bulk' || g, 'x' FROM generate_series(1, 5100) g`,
            );
            await client.query(
                `INSERT INTO auth_user_profiles (user_id, manager_id)
                 SELECT id, $1 FROM auth_users WHERE login LIKE 'bulk%'`,
                [boss],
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

    describe('managerChain', () => {
        it('returns managers from the nearest to the top, without the user', async () => {
            const top = await addUser('top');
            const mid = await addUser('mid', { managerId: top });
            const low = await addUser('low', { managerId: mid });
            expect(await query.managerChain(low)).toEqual([mid, top]);
            expect(await query.managerChain(top)).toEqual([]);
        });

        it('terminates on a cycle in the data', async () => {
            const a = await addUser('a');
            const b = await addUser('b', { managerId: a });
            await setManager(a, b);
            expect(await query.managerChain(a)).toEqual([b]);
        });
    });
});
