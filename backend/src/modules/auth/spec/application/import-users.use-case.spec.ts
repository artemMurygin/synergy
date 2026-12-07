/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { InMemoryTransactionRunner } from '../../../../database/postgres/testing/in-memory-transaction-runner';
import { ImportUsersUseCase } from '../../application/import-users.use-case';
import { ProvisionEmployee } from '../../application/provision-employee';
import { SeedDirectoryUseCase } from '../../application/seed-users.use-case';
import {
    FakeDepartments,
    FakeProfiles,
    FakeUsers,
    fakeClock,
    fakeHasher,
} from '../../application/test-doubles';
import { UserImportInvalidError } from '../../domain/errors';

const HASH = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';
const ID1 = '11111111-1111-4111-8111-111111111111';
const DEPARTMENT_ID = 'dep-1';

const generator = { generate: () => 'generated-password' };

class RollbackTransactionRunner extends InMemoryTransactionRunner {
    constructor(
        private readonly users: FakeUsers,
        private readonly isFailingOnCommit: boolean,
    ) {
        super();
    }

    override async run<T>(work: () => Promise<T>): Promise<T> {
        const snapshot = new Map(this.users.byId);
        try {
            const result = await super.run(work);
            if (this.isFailingOnCommit) throw new Error('boom');
            return result;
        } catch (error: unknown) {
            this.users.byId.clear();
            snapshot.forEach((user, id) => this.users.byId.set(id, user));
            throw error;
        }
    }
}

function setup(options: { failOnCommit?: boolean } = {}) {
    const users = new FakeUsers();
    const tx = new RollbackTransactionRunner(users, options.failOnCommit === true);
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    const provision = new ProvisionEmployee(
        users,
        profiles,
        departments,
        fakeHasher,
        generator,
        fakeClock,
    );
    const seed = new SeedDirectoryUseCase(
        users,
        profiles,
        departments,
        provision,
        fakeHasher,
        generator,
        fakeClock,
        tx,
    );
    return { useCase: new ImportUsersUseCase(seed), users, departments };
}

const body = () => ({
    departments: [{ id: DEPARTMENT_ID, name: 'Продажи' }],
    users: [
        {
            id: ID1,
            login: 'ivan',
            lastName: 'Иванов',
            firstName: 'Иван',
            departmentId: DEPARTMENT_ID,
            passwordHash: HASH,
        },
    ],
});

describe('ImportUsersUseCase', () => {
    it('loads the snapshot and reports created entities without passwords', async () => {
        const { useCase, users } = setup();

        const report = await useCase.execute(body(), { dryRun: false });

        expect(report).toEqual({
            dryRun: false,
            departments: { created: [DEPARTMENT_ID], skipped: [] },
            users: { created: [{ userId: ID1, login: 'ivan' }], skipped: [] },
        });
        expect(JSON.stringify(report)).not.toContain(HASH);
        expect(users.byId.has(ID1)).toBe(true);
    });

    it('reports the same as a real load on dryRun and writes nothing', async () => {
        const { useCase, users } = setup();
        const real = await setup().useCase.execute(body(), { dryRun: false });

        const report = await useCase.execute(body(), { dryRun: true });

        expect(report).toEqual({ ...real, dryRun: true });
        expect(users.byId.size).toBe(0);
    });

    it('does not mask a database failure on dryRun as a report', async () => {
        const { useCase } = setup({ failOnCommit: true });

        await expect(useCase.execute(body(), { dryRun: false })).rejects.toThrow('boom');
    });

    it('rejects a body that fails the schema', async () => {
        const { useCase } = setup();

        const error = await useCase
            .execute({ users: [{ login: 'x' }] }, { dryRun: false })
            .catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(UserImportInvalidError);
        expect((error as UserImportInvalidError).code).toBe('USER_IMPORT_INVALID');
        expect((error as UserImportInvalidError).problems.length).toBeGreaterThan(0);
    });

    it('turns a seed validation error into UserImportInvalidError and creates nothing', async () => {
        const { useCase, users } = setup();
        const invalid = body();
        invalid.users[0] = { ...invalid.users[0], passwordHash: 'plain' };

        const error = await useCase.execute(invalid, { dryRun: false }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(UserImportInvalidError);
        expect(users.byId.size).toBe(0);
    });
});
