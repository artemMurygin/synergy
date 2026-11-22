import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { Department } from '../domain/department';
import { DepartmentName } from '../domain/department-name';
import { EmployeeProfile } from '../domain/employee-profile';
import { PasswordResetRequestAlreadyOpenError } from '../domain/errors';
import { Login } from '../domain/login';
import { PasswordHash } from '../domain/password-hash';
import { PasswordResetComment } from '../domain/password-reset-comment';
import { PasswordResetRequest } from '../domain/password-reset-request';
import { PersonName } from '../domain/person-name';
import { User } from '../domain/user';
import { PasswordResetRequestQuery } from './password-reset-request.query';
import { PasswordResetRequestRepository } from './password-reset-request.repository';
import { SlonikDepartmentRepository } from './slonik-department.repository';
import { SlonikUserProfileRepository } from './slonik-user-profile.repository';
import { SlonikUserRepository } from './slonik-user.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-01-01T00:00:00.000Z');
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);

describe.skipIf(adminUrl === undefined)('Postgres password reset requests', () => {
    const dbName = `auth_pwr_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let tx: TransactionRunner;
    let users: SlonikUserRepository;
    let profiles: SlonikUserProfileRepository;
    let departments: SlonikDepartmentRepository;
    let requests: PasswordResetRequestRepository;
    let query: PasswordResetRequestQuery;

    async function createUser(
        login: string,
        withProfile = false,
        departmentId?: string,
    ): Promise<User> {
        const user = User.createWithTemporaryPassword({
            id: randomUUID(),
            login: Login.of(login),
            passwordHash: PasswordHash.of('$argon2id$fake'),
            now: T0,
        });
        await users.save(user);
        if (withProfile) {
            await profiles.save(
                EmployeeProfile.create({
                    userId: user.id,
                    name: PersonName.of({ lastName: 'Иванов', firstName: 'Иван' }),
                    departmentId,
                }),
            );
        }
        return user;
    }

    const open = (userId: string, at: Date, comment?: string): PasswordResetRequest =>
        PasswordResetRequest.open({
            id: randomUUID(),
            userId,
            comment: PasswordResetComment.fromOptional(comment),
            now: at,
        });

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
        tx = new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } }));
        users = new SlonikUserRepository(pool, tx);
        profiles = new SlonikUserProfileRepository(tx);
        departments = new SlonikDepartmentRepository(tx);
        requests = new PasswordResetRequestRepository(tx);
        query = new PasswordResetRequestQuery(tx);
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
        await client.query('DELETE FROM auth_password_reset_requests');
        await client.query('DELETE FROM auth_user_profiles');
        await client.query('DELETE FROM auth_departments');
        await client.query('DELETE FROM auth_users');
    });

    describe('repository', () => {
        it('opens, reads, touches and rejects a request', async () => {
            const employee = await createUser('ivanov');
            const admin = await createUser('admin');
            const request = open(employee.id, minutes(1), 'забыл');
            await requests.save(request);

            const found = await requests.findOpenByUserIdForUpdate(employee.id);
            expect(found?.id).toBe(request.id);
            expect(found?.status).toBe('open');
            expect(found?.comment?.value).toBe('забыл');
            expect(found?.createdAt).toEqual(minutes(1));

            found?.touch(PasswordResetComment.fromOptional('снова'), minutes(5));
            if (found) await requests.save(found);
            const touched = await requests.findByIdForUpdate(request.id);
            expect(touched?.comment?.value).toBe('снова');
            expect(touched?.lastRequestedAt).toEqual(minutes(5));
            expect(touched?.createdAt).toEqual(minutes(1));

            touched?.reject(admin.id, minutes(9));
            if (touched) await requests.save(touched);
            const closed = await requests.findByIdForUpdate(request.id);
            expect(closed?.status).toBe('rejected');
            expect(closed?.closedAt).toEqual(minutes(9));
            expect(closed?.closedBy).toBe(admin.id);
            expect(await requests.findOpenByUserIdForUpdate(employee.id)).toBeNull();
        });

        it('returns null for an unknown request', async () => {
            expect(await requests.findByIdForUpdate(randomUUID())).toBeNull();
        });

        it('rejects a second open request of the same employee', async () => {
            const employee = await createUser('ivanov');
            await requests.save(open(employee.id, minutes(1)));
            await expect(requests.save(open(employee.id, minutes(2)))).rejects.toBeInstanceOf(
                PasswordResetRequestAlreadyOpenError,
            );
        });

        it('saves a new open request after the previous one is cancelled', async () => {
            const employee = await createUser('ivanov');
            const first = open(employee.id, minutes(1));
            await requests.save(first);
            first.cancel(minutes(2));
            await requests.save(first);
            const second = open(employee.id, minutes(3));
            await requests.save(second);
            expect((await requests.findOpenByUserIdForUpdate(employee.id))?.id).toBe(second.id);
        });
    });

    describe('query', () => {
        it('lists only open requests from the oldest to the newest with the total', async () => {
            const admin = await createUser('admin');
            const a = await createUser('a');
            const b = await createUser('b');
            const c = await createUser('c');
            const d = await createUser('d');
            const rb = open(b.id, minutes(2));
            const ra = open(a.id, minutes(1));
            const rc = open(c.id, minutes(3));
            const rd = open(d.id, minutes(0));
            rd.reject(admin.id, minutes(4));
            for (const r of [rb, ra, rc, rd]) await requests.save(r);

            const page = await query.listOpen({ limit: 10, offset: 0 });
            expect(page.items.map((r) => r.id)).toEqual([ra.id, rb.id, rc.id]);
            expect(page.total).toBe(3);

            const second = await query.listOpen({ limit: 2, offset: 2 });
            expect(second.items.map((r) => r.id)).toEqual([rc.id]);
            expect(second.total).toBe(3);
        });

        it('filters by employee and returns an empty page with total 0', async () => {
            const a = await createUser('a');
            const b = await createUser('b');
            const ra = open(a.id, minutes(1));
            await requests.save(ra);
            const filtered = await query.listOpen({ limit: 10, offset: 0, employeeId: a.id });
            expect(filtered.items.map((r) => r.id)).toEqual([ra.id]);
            expect(filtered.total).toBe(1);
            const none = await query.listOpen({ limit: 10, offset: 0, employeeId: b.id });
            expect(none).toEqual({ items: [], total: 0 });
        });

        it('joins employee data, with a null department when there is none', async () => {
            const department = Department.create({
                id: randomUUID(),
                name: DepartmentName.of('Разработка'),
            });
            await departments.save(department);
            const withDepartment = await createUser('ivanov', true, department.id);
            const bare = await createUser('bare');
            await requests.save(open(withDepartment.id, minutes(1), 'комментарий'));
            await requests.save(open(bare.id, minutes(2)));

            const { items } = await query.listOpen({ limit: 10, offset: 0 });
            expect(items[0]?.employee).toEqual({
                id: withDepartment.id,
                login: 'ivanov',
                fullName: 'Иванов Иван',
                department: { id: department.id, name: 'Разработка' },
            });
            expect(items[0]?.comment).toBe('комментарий');
            expect(items[1]?.employee.department).toBeNull();
            expect(items[1]?.employee.fullName).toBe('bare');
            expect(items[1]?.comment).toBeNull();
        });

        it('findById returns a request of any status', async () => {
            const admin = await createUser('admin');
            const employee = await createUser('ivanov');
            const request = open(employee.id, minutes(1));
            request.reject(admin.id, minutes(6));
            await requests.save(request);
            const view = await query.findById(request.id);
            expect(view?.status).toBe('rejected');
            expect(view?.closedAt).toEqual(minutes(6));
            expect(view?.createdAt).toEqual(minutes(1));
            expect(await query.findById(randomUUID())).toBeNull();
        });
    });
});
