import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { Department } from '../../domain/department';
import { DepartmentName } from '../../domain/department-name';
import { Email } from '../../domain/email';
import { EmployeeProfile } from '../../domain/employee-profile';
import { Login } from '../../domain/login';
import { PasswordHash } from '../../domain/password-hash';
import { PersonName } from '../../domain/person-name';
import type { Role } from '../../domain/role';
import { User } from '../../domain/user';
import { SlonikDepartmentRepository } from '../../infrastructure/slonik-department.repository';
import { SlonikUserProfileRepository } from '../../infrastructure/slonik-user-profile.repository';
import { SlonikUserRepository } from '../../infrastructure/slonik-user.repository';
import { SlonikUserTransferExportQuery } from '../../infrastructure/slonik-user-transfer-export.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-01-01T00:00:00.000Z');

describe.skipIf(adminUrl === undefined)('SlonikUserTransferExportQuery', () => {
    const dbName = `auth_xfer_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let users: SlonikUserRepository;
    let profiles: SlonikUserProfileRepository;
    let departments: SlonikDepartmentRepository;
    let query: SlonikUserTransferExportQuery;

    async function addUser(
        login: string,
        opts: {
            hash?: string;
            mustChange?: boolean;
            active?: boolean;
            roles?: Role[];
            profile?: { departmentId?: string; position?: string; email?: string };
        } = {},
    ): Promise<User> {
        const user = User.create({
            id: randomUUID(),
            login: Login.of(login),
            passwordHash: PasswordHash.of(opts.hash ?? `$argon2id$hash-${login}`),
            mustChangePassword: opts.mustChange ?? true,
            isActive: true,
            createdAt: T0,
        });
        await users.save(user);
        if (opts.active === false) await users.setActive(user.id, false);
        if (opts.roles !== undefined) await users.assignRoles(user.id, opts.roles);
        if (opts.profile !== undefined) {
            await profiles.save(
                EmployeeProfile.create({
                    userId: user.id,
                    name: PersonName.of({ lastName: 'Иванов', firstName: 'Иван' }),
                    departmentId: opts.profile.departmentId,
                    position: opts.profile.position,
                    email:
                        opts.profile.email === undefined ? undefined : Email.of(opts.profile.email),
                }),
            );
        }
        return user;
    }

    async function addDepartment(
        name: string,
        headUserId?: string,
        parentId?: string,
    ): Promise<Department> {
        const dep = Department.create({
            id: randomUUID(),
            name: DepartmentName.of(name),
            headUserId,
            parentId,
        });
        await departments.save(dep);
        return dep;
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
        profiles = new SlonikUserProfileRepository(tx);
        departments = new SlonikDepartmentRepository(tx);
        query = new SlonikUserTransferExportQuery(tx);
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
        await client.query('DELETE FROM auth_roles WHERE system_key IS NULL');
    });

    it('exports departments with parent and an active head only', async () => {
        const head = await addUser('head');
        const gone = await addUser('gone', { active: false });
        const root = await addDepartment('Корень', head.id);
        const child = await addDepartment('Дочерний', gone.id, root.id);
        const bare = await addDepartment('Без руководителя');

        const { departments: rows } = await query.snapshot();

        expect(rows).toHaveLength(3);
        expect(rows).toContainEqual({ id: root.id, name: 'Корень', head: head.id });
        expect(rows).toContainEqual({ id: child.id, name: 'Дочерний', parent: root.id });
        expect(rows).toContainEqual({ id: bare.id, name: 'Без руководителя' });
    });

    it('exports all users including dismissed ones with hash and flags', async () => {
        const dep = await addDepartment('Отдел');
        const full = await addUser('full', {
            hash: '$argon2id$full',
            mustChange: false,
            profile: { departmentId: dep.id, position: 'Тестировщик', email: 'a@b.ru' },
        });
        const dismissed = await addUser('dismissed', { active: false, profile: {} });

        const { users: rows } = await query.snapshot();

        expect(rows).toHaveLength(2);
        expect(rows).toContainEqual({
            id: full.id,
            login: 'full',
            passwordHash: '$argon2id$full',
            mustChangePassword: false,
            isActive: true,
            lastName: 'Иванов',
            firstName: 'Иван',
            departmentId: dep.id,
            position: 'Тестировщик',
            email: 'a@b.ru',
            roles: [],
        });
        expect(rows).toContainEqual({
            id: dismissed.id,
            login: 'dismissed',
            passwordHash: '$argon2id$hash-dismissed',
            mustChangePassword: true,
            isActive: false,
            lastName: 'Иванов',
            firstName: 'Иван',
            roles: [],
        });
    });

    it('exports a legacy user without profile fields', async () => {
        const legacy = await addUser('legacy');

        const { users: rows } = await query.snapshot();

        expect(rows).toEqual([
            {
                id: legacy.id,
                login: 'legacy',
                passwordHash: '$argon2id$hash-legacy',
                mustChangePassword: true,
                isActive: true,
                roles: [],
            },
        ]);
    });

    it('exports only system roles admin and developer, not custom ones', async () => {
        const user = await addUser('roles', { roles: ['admin', 'developer'] });
        const customId = randomUUID();
        await client.query(
            `INSERT INTO auth_roles (id, name, name_key) VALUES ($1, 'Custom', 'custom')`,
            [customId],
        );
        await client.query(`INSERT INTO auth_user_roles (user_id, role_id) VALUES ($1, $2)`, [
            user.id,
            customId,
        ]);

        const { users: rows } = await query.snapshot();

        expect(rows).toHaveLength(1);
        expect(rows[0]?.roles).toEqual(['admin', 'developer']);
    });
});
