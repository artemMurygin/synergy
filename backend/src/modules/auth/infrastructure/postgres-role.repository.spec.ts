import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { migrateBefore } from '../../../database/postgres/testing/migrate-before';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { AccessRole } from '../domain/access/access-role';
import type { PermissionGrant } from '../domain/access/permission-grant';
import { RoleName } from '../domain/access/role-name';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { User } from '../domain/user';
import { SlonikRoleQuery } from './slonik-role.query';
import { SlonikRoleRepository } from './slonik-role.repository';
import { SlonikUserRepository } from './slonik-user.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const DEVELOPER_ID = '00000000-0000-4000-8000-000000000002';
const EMPLOYEE_ID = '00000000-0000-4000-8000-000000000003';

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-01-01T00:00:00.000Z');

const sortedGrants = (grants: readonly PermissionGrant[]): PermissionGrant[] =>
    [...grants].sort((a, b) => a.permission.localeCompare(b.permission));

function newRole(name: string, grants: PermissionGrant[] = []): AccessRole {
    return AccessRole.create({
        id: randomUUID(),
        name: RoleName.of(name),
        description: `Описание ${name}`,
        grants,
        now: T0,
    });
}

async function createDatabase(prefix: string): Promise<{ dbName: string; dbUrl: string }> {
    const dbName = `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    return { dbName, dbUrl: withDatabase(adminUrl ?? '', dbName) };
}

async function dropDatabase(dbName: string): Promise<void> {
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
}

describe.skipIf(adminUrl === undefined)('Slonik role repository and query', () => {
    let dbName: string;
    let client: Client;
    let pool: DatabasePool;
    let roles: SlonikRoleRepository;
    let query: SlonikRoleQuery;
    let users: SlonikUserRepository;

    const addUser = async (login = `u-${randomUUID()}`): Promise<string> => {
        const user = User.createWithTemporaryPassword({
            id: randomUUID(),
            login: Login.of(login),
            passwordHash: PasswordHash.of('$argon2id$fake'),
            now: T0,
        });
        await users.save(user);
        return user.id;
    };

    beforeAll(async () => {
        const created = await createDatabase('auth_roles_repo');
        dbName = created.dbName;
        await migrate(created.dbUrl);
        client = new Client({ connectionString: created.dbUrl });
        await client.connect();
        pool = await createPool(created.dbUrl);
        const tx = new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } }));
        roles = new SlonikRoleRepository(tx);
        query = new SlonikRoleQuery(tx);
        users = new SlonikUserRepository(pool, tx);
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        await dropDatabase(dbName);
    });

    describe('seeded system roles', () => {
        it('has admin, developer and employee with fixed ids', async () => {
            const admin = await roles.findById(ADMIN_ID);
            const developer = await roles.findById(DEVELOPER_ID);
            const employee = await roles.findById(EMPLOYEE_ID);
            expect(admin?.systemKey).toBe('admin');
            expect(developer?.systemKey).toBe('developer');
            expect(employee?.systemKey).toBe('employee');
        });

        it('gives employee and developer own-scoped task and transcript rights', async () => {
            const expected = sortedGrants([
                { permission: 'tasks.create' },
                { permission: 'tasks.read', scope: 'own' },
                { permission: 'tasks.update', scope: 'own' },
                { permission: 'tasks.delete', scope: 'own' },
                { permission: 'transcripts.read', scope: 'own' },
                { permission: 'transcripts.update', scope: 'own' },
            ]);
            expect(sortedGrants((await roles.findById(EMPLOYEE_ID))?.grants ?? [])).toEqual(
                expected,
            );
            expect(sortedGrants((await roles.findById(DEVELOPER_ID))?.grants ?? [])).toEqual(
                expected,
            );
        });

        it('gives admin the whole catalog with scope all', async () => {
            const admin = await roles.findById(ADMIN_ID);
            expect(admin?.grants).toHaveLength(9);
            for (const grant of admin?.grants ?? []) {
                if (
                    grant.permission === 'tasks.create' ||
                    grant.permission === 'site_monitor.read' ||
                    grant.permission === 'catalog.edit' ||
                    grant.permission === 'recruiting.screen'
                )
                    expect(grant.scope).toBeUndefined();
                else expect(grant.scope).toBe('all');
            }
        });
    });

    describe('RoleRepository', () => {
        it('saves a role with grants and reads it back', async () => {
            const role = newRole('Руководитель', [
                { permission: 'tasks.read', scope: 'subordinates' },
                { permission: 'tasks.create' },
            ]);
            await roles.save(role);

            const found = await roles.findById(role.id);
            expect(found?.name.value).toBe('Руководитель');
            expect(found?.description).toBe('Описание Руководитель');
            expect(found?.systemKey).toBeNull();
            expect(found?.createdAt).toEqual(T0);
            expect(found?.updatedAt).toEqual(T0);
            expect(sortedGrants(found?.grants ?? [])).toEqual(
                sortedGrants([
                    { permission: 'tasks.read', scope: 'subordinates' },
                    { permission: 'tasks.create' },
                ]),
            );
        });

        it('returns null for an unknown id', async () => {
            expect(await roles.findById(randomUUID())).toBeNull();
        });

        it('replaces the grants on repeated save', async () => {
            const role = newRole('Аналитик', [{ permission: 'tasks.read', scope: 'own' }]);
            await roles.save(role);
            role.replaceGrants(
                [{ permission: 'transcripts.read', scope: 'all' }],
                new Date(T0.getTime() + 1000),
            );
            await roles.save(role);

            const found = await roles.findById(role.id);
            expect(found?.grants).toEqual([{ permission: 'transcripts.read', scope: 'all' }]);
            expect(found?.updatedAt).toEqual(new Date(T0.getTime() + 1000));
        });

        it('saves a role without grants', async () => {
            const role = newRole('Пустая');
            await roles.save(role);
            expect((await roles.findById(role.id))?.grants).toEqual([]);
        });

        it('finds a role by name key, ignoring case and spaces', async () => {
            const role = newRole('  Ключевая Роль ');
            await roles.save(role);
            const found = await roles.findByNameKey(RoleName.of('КЛЮЧЕВАЯ роль').key);
            expect(found?.id).toBe(role.id);
            expect(await roles.findByNameKey('нет такой')).toBeNull();
        });

        it('rejects a second role with the same name key', async () => {
            await roles.save(newRole('Дубль'));
            await expect(roles.save(newRole('дубль'))).rejects.toThrow();
        });

        it('finds several roles by ids and skips unknown ones', async () => {
            const a = newRole('Групповая А');
            const b = newRole('Групповая Б');
            await roles.save(a);
            await roles.save(b);
            const found = await roles.findByIds([a.id, b.id, randomUUID()]);
            expect(found.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
            expect(await roles.findByIds([])).toEqual([]);
        });

        it('deletes a role together with its grants', async () => {
            const role = newRole('Удаляемая', [{ permission: 'tasks.read', scope: 'own' }]);
            await roles.save(role);
            await roles.delete(role.id);

            expect(await roles.findById(role.id)).toBeNull();
            const left = await client.query(
                'SELECT 1 FROM auth_role_permissions WHERE role_id = $1',
                [role.id],
            );
            expect(left.rowCount).toBe(0);
        });
    });

    describe('RoleQuery', () => {
        it('counts assignments of a role', async () => {
            const role = newRole('Считаемая');
            await roles.save(role);
            expect(await query.countAssignments(role.id)).toBe(0);

            const first = await addUser();
            const second = await addUser();
            await users.replaceRoleIds(first, [role.id]);
            await users.replaceRoleIds(second, [role.id, DEVELOPER_ID]);

            expect(await query.countAssignments(role.id)).toBe(2);
            expect(await query.countAssignments(DEVELOPER_ID)).toBeGreaterThanOrEqual(1);
        });

        it('lists roles with assignment counts, system roles included', async () => {
            const role = newRole('Для списка', [{ permission: 'tasks.read', scope: 'own' }]);
            await roles.save(role);
            await users.replaceRoleIds(await addUser(), [role.id]);

            const items = await query.list();
            const mine = items.find((item) => item.role.id === role.id);
            expect(mine?.assignmentCount).toBe(1);
            expect(mine?.role.grants).toEqual([{ permission: 'tasks.read', scope: 'own' }]);
            const ids = items.map((item) => item.role.id);
            expect(ids).toEqual(expect.arrayContaining([ADMIN_ID, DEVELOPER_ID, EMPLOYEE_ID]));
        });

        it('returns the roles of a user with their grants', async () => {
            const role = newRole('Пользовательская', [
                { permission: 'transcripts.read', scope: 'department' },
            ]);
            await roles.save(role);
            const userId = await addUser();
            await users.replaceRoleIds(userId, [role.id, DEVELOPER_ID]);

            const found = await query.findForUser(userId);
            expect(found.map((r) => r.id).sort()).toEqual([role.id, DEVELOPER_ID].sort());
            const custom = found.find((r) => r.id === role.id);
            expect(custom?.grants).toEqual([
                { permission: 'transcripts.read', scope: 'department' },
            ]);
            expect(found.find((r) => r.id === DEVELOPER_ID)?.grants).toHaveLength(6);
        });

        it('returns an empty list for a user without roles', async () => {
            expect(await query.findForUser(await addUser())).toEqual([]);
        });
    });
});

describe.skipIf(adminUrl === undefined)('053_access_roles migration', () => {
    let dbName: string;
    let client: Client;
    let adminUserId: string;
    let developerUserId: string;
    let bothUserId: string;
    let plainUserId: string;

    const rows = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const createUser = async (): Promise<string> => {
        const created = await rows(
            `INSERT INTO auth_users (login, password_hash) VALUES ($1, 'hash') RETURNING id`,
            [`u-${randomUUID()}`],
        );
        return String(created[0]?.id);
    };

    beforeAll(async () => {
        const created = await createDatabase('auth_roles_mig');
        dbName = created.dbName;
        await migrateBefore(created.dbUrl, '053');
        client = new Client({ connectionString: created.dbUrl });
        await client.connect();
        adminUserId = await createUser();
        developerUserId = await createUser();
        bothUserId = await createUser();
        plainUserId = await createUser();
        for (const [userId, role] of [
            [adminUserId, 'admin'],
            [developerUserId, 'developer'],
            [bothUserId, 'admin'],
            [bothUserId, 'developer'],
        ]) {
            await client.query('INSERT INTO auth_user_roles (user_id, role) VALUES ($1, $2)', [
                userId,
                role,
            ]);
        }
        await migrate(created.dbUrl);
    }, 60_000);

    afterAll(async () => {
        await client.end();
        await dropDatabase(dbName);
    });

    const keysOf = async (userId: string): Promise<string[]> =>
        (
            await rows(
                `SELECT r.system_key FROM auth_user_roles ur
                 JOIN auth_roles r ON r.id = ur.role_id
                 WHERE ur.user_id = $1 ORDER BY r.system_key`,
                [userId],
            )
        ).map((row) => String(row.system_key));

    it('keeps the admin assignment', async () => {
        expect(await keysOf(adminUserId)).toEqual(['admin']);
    });

    it('keeps the developer assignment', async () => {
        expect(await keysOf(developerUserId)).toEqual(['developer']);
    });

    it('keeps both assignments of a user with two roles', async () => {
        expect(await keysOf(bothUserId)).toEqual(['admin', 'developer']);
    });

    it('does not invent assignments, employee is never stored', async () => {
        expect(await keysOf(plainUserId)).toEqual([]);
        const employee = await rows(`SELECT 1 FROM auth_user_roles WHERE role_id = $1`, [
            EMPLOYEE_ID,
        ]);
        expect(employee).toHaveLength(0);
    });

    it('drops the role column and uses (user_id, role_id) as the primary key', async () => {
        const columns = await rows(
            `SELECT column_name FROM information_schema.columns
             WHERE table_name = 'auth_user_roles' ORDER BY column_name`,
        );
        expect(columns.map((c) => c.column_name)).toEqual(['role_id', 'user_id']);
        const pk = await rows(
            `SELECT a.attname FROM pg_index i
             JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
             WHERE i.indrelid = 'auth_user_roles'::regclass AND i.indisprimary
             ORDER BY a.attname`,
        );
        expect(pk.map((c) => c.attname)).toEqual(['role_id', 'user_id']);
    });

    it('refuses to delete a role that is assigned', async () => {
        await expect(
            client.query('DELETE FROM auth_roles WHERE id = $1', [ADMIN_ID]),
        ).rejects.toThrow(/foreign key/);
    });

    it('makes system_key unique', async () => {
        await expect(
            client.query(
                `INSERT INTO auth_roles (id, name, name_key, system_key)
                 VALUES ($1, 'Другой админ', 'другой админ', 'admin')`,
                [randomUUID()],
            ),
        ).rejects.toThrow(/duplicate key/);
    });

    it('056 drops manager_id and its index from the profile', async () => {
        const columns = await rows(
            `SELECT column_name FROM information_schema.columns
             WHERE table_name = 'auth_user_profiles' AND column_name = 'manager_id'`,
        );
        expect(columns).toEqual([]);
        const indexes = await rows(
            `SELECT indexname FROM pg_indexes
             WHERE tablename = 'auth_user_profiles' AND indexname = 'auth_user_profiles_manager_idx'`,
        );
        expect(indexes).toEqual([]);
    });
});

describe.skipIf(adminUrl === undefined)('056_drop_profile_manager migration', () => {
    let dbName: string;
    let client: Client;

    const createUser = async (isActive: boolean): Promise<string> => {
        const created = await client.query<{ id: string }>(
            `INSERT INTO auth_users (login, password_hash, is_active)
             VALUES ($1, 'hash', $2) RETURNING id`,
            [`u-${randomUUID()}`, isActive],
        );
        const id = created.rows.at(0)?.id;
        if (id === undefined) throw new Error('User was not created');
        return id;
    };

    beforeAll(async () => {
        const created = await createDatabase('auth_head_mig');
        dbName = created.dbName;
        await migrateBefore(created.dbUrl, '056');
        client = new Client({ connectionString: created.dbUrl });
        await client.connect();
        const dismissedHead = await createUser(false);
        const activeHead = await createUser(true);
        await client.query(
            `INSERT INTO auth_departments (id, name, head_user_id)
             VALUES ('gone', 'С уволенным', $1), ('kept', 'С активным', $2)`,
            [dismissedHead, activeHead],
        );
        await migrate(created.dbUrl);
    }, 60_000);

    afterAll(async () => {
        await client.end();
        await dropDatabase(dbName);
    });

    it('clears the head of a department headed by a dismissed employee and keeps an active one', async () => {
        const heads = await client.query<{ id: string; is_active: boolean | null }>(
            `SELECT d.id, u.is_active FROM auth_departments d
             LEFT JOIN auth_users u ON u.id = d.head_user_id
             ORDER BY d.id`,
        );
        expect(heads.rows).toEqual([
            { id: 'gone', is_active: null },
            { id: 'kept', is_active: true },
        ]);
    });
});
