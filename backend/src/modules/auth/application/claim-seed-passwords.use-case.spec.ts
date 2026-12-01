import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import {
    AccessTokenInvalidError,
    SeedInputInvalidError,
    SeedPasswordsNotFoundError,
} from '../domain/errors';
import { Login } from '../domain/login';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import {
    mergeSeedPasswords,
    type SeedPasswordBatch,
    type SeedPasswordEntry,
} from '../domain/seed-password';
import { ClaimSeedPasswordsUseCase } from './claim-seed-passwords.use-case';
import { ProvisionEmployee } from './provision-employee';
import { SeedInputSourcePort } from './seed-input-source.port';
import { SeedDirectoryUseCase, type SeedInput } from './seed-users.use-case';
import {
    FakeAdminLock,
    FakeDepartments,
    FakeProfiles,
    FakeUsers,
    fakeClock,
    fakeHasher,
    fakeTx,
    NOW,
} from './test-doubles';

const employee = (login: string): SeedInput['users'][number] => ({
    login,
    lastName: 'Иванов',
    firstName: 'Иван',
});

class FakeVault extends SeedPasswordVaultPort {
    batch: SeedPasswordBatch | null = null;
    configured = true;
    failure: Error | undefined;

    isConfigured(): boolean {
        return this.configured;
    }

    store(entries: readonly SeedPasswordEntry[], now: Date): Promise<{ total: number }> {
        if (this.failure !== undefined) return Promise.reject(this.failure);
        this.batch = mergeSeedPasswords(this.batch, entries, now);
        return Promise.resolve({ total: this.batch.passwords.length });
    }

    claim(): Promise<SeedPasswordBatch> {
        const batch = this.batch;
        this.batch = null;
        return batch === null
            ? Promise.reject(new SeedPasswordsNotFoundError())
            : Promise.resolve(batch);
    }
}

class FakeSource extends SeedInputSourcePort {
    input: SeedInput = { departments: [], users: [employee('ivanov'), employee('petrov')] };

    load(): Promise<SeedInput> {
        return Promise.resolve(this.input);
    }
}

interface Setup {
    useCase: ClaimSeedPasswordsUseCase;
    users: FakeUsers;
    vault: FakeVault;
    source: FakeSource;
    lock: FakeAdminLock;
    seedDirectory: SeedDirectoryUseCase;
    info: ReturnType<typeof vi.fn>;
}

function setup(): Setup {
    const users = new FakeUsers();
    const profiles = new FakeProfiles();
    const departments = new FakeDepartments(profiles);
    let generatedCount = 0;
    const generator = { generate: (): string => `Secret-${String((generatedCount += 1))}` };
    const provision = new ProvisionEmployee(
        users,
        profiles,
        departments,
        fakeHasher,
        generator,
        fakeClock,
    );
    const seedDirectory = new SeedDirectoryUseCase(
        users,
        profiles,
        departments,
        provision,
        fakeHasher,
        generator,
        fakeClock,
        fakeTx,
    );
    const vault = new FakeVault();
    const source = new FakeSource();
    const lock = new FakeAdminLock();
    const logger = new PinoLogger({});
    const info = vi.fn();
    vi.spyOn(logger, 'info').mockImplementation(info);
    const useCase = new ClaimSeedPasswordsUseCase(
        source,
        seedDirectory,
        vault,
        users,
        lock,
        fakeClock,
        logger,
    );
    return { useCase, users, vault, source, lock, seedDirectory, info };
}

describe('ClaimSeedPasswordsUseCase', () => {
    it.each([true, false])(
        'seeds an empty directory without an actor and returns the passwords (file configured: %s)',
        async (configured) => {
            const { useCase, users, vault } = setup();
            vault.configured = configured;

            const batch = await useCase.execute({});

            expect(users.byId.size).toBe(2);
            expect(batch.createdAt).toBe(NOW.toISOString());
            expect(batch.passwords.map((entry) => [entry.login, entry.temporaryPassword])).toEqual([
                ['ivanov', 'Secret-1'],
                ['petrov', 'Secret-2'],
            ]);
            const created = await users.findByLogin(Login.of('ivanov'));
            expect(created?.mustChangePassword).toBe(true);
            expect(created?.passwordHash.value).toBe('hash:Secret-1');
            expect(vault.batch).toBeNull();
        },
    );

    it('rejects a call without an actor once there are users, creating nobody', async () => {
        const { useCase, users, source, lock } = setup();
        await useCase.execute({});
        source.input = { departments: [], users: [employee('sidorov')] };

        await expect(useCase.execute({})).rejects.toBeInstanceOf(AccessTokenInvalidError);

        expect(users.byId.size).toBe(2);
        expect(lock.acquire).toHaveBeenCalledTimes(2);
    });

    it('rejects the anonymous call that lost the race for the empty directory', async () => {
        const { useCase, users, lock } = setup();
        users.hasAny.mockResolvedValueOnce(true);

        await expect(useCase.execute({})).rejects.toBeInstanceOf(AccessTokenInvalidError);

        expect(lock.acquire).toHaveBeenCalledBefore(users.hasAny);
        expect(users.save).not.toHaveBeenCalled();
    });

    it('lets an admin add new employees and returns only their passwords', async () => {
        const { useCase, source } = setup();
        await useCase.execute({});
        source.input = { departments: [], users: [employee('ivanov'), employee('sidorov')] };

        const batch = await useCase.execute({ actorId: 'admin-1' });

        expect(batch.passwords.map((entry) => entry.login)).toEqual(['sidorov']);
    });

    it('returns the passwords left unclaimed by the command line seed', async () => {
        const { useCase, vault, seedDirectory, source } = setup();
        await seedDirectory.execute(source.input);
        vault.batch = {
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            passwords: [{ userId: 'u-1', login: 'ivanov', temporaryPassword: 'Left' }],
        };

        const batch = await useCase.execute({ actorId: 'admin-1' });

        expect(batch.passwords.map((entry) => entry.temporaryPassword)).toEqual(['Left']);
    });

    it.each([true, false])(
        'finds nothing when nobody is created (file configured: %s)',
        async (configured) => {
            const { useCase, vault } = setup();
            vault.configured = configured;
            await useCase.execute({});

            await expect(useCase.execute({ actorId: 'admin-1' })).rejects.toBeInstanceOf(
                SeedPasswordsNotFoundError,
            );
        },
    );

    it('stores the passwords inside the transaction, so a failed write rolls the seed back', async () => {
        const { useCase, vault } = setup();
        vault.failure = new Error('EACCES');
        const rolledBack = vi.fn();
        const run = fakeTx.run.bind(fakeTx);
        const spy = vi.spyOn(fakeTx, 'run').mockImplementation(async (work) => {
            try {
                return await run(work);
            } catch (error: unknown) {
                rolledBack();
                throw error;
            }
        });

        await expect(useCase.execute({})).rejects.toThrow('EACCES');

        expect(rolledBack).toHaveBeenCalled();
        spy.mockRestore();
    });

    it('reports an invalid seed file without the personal data of employees', async () => {
        const { useCase, users, source } = setup();
        source.input = { departments: [], users: [employee('ivanov'), employee('ivanov')] };

        const error: unknown = await useCase.execute({}).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(SeedInputInvalidError);
        expect(JSON.stringify(error)).not.toContain('"ivanov"');
        expect(users.byId.size).toBe(0);
    });

    it('logs who claimed and how many, without logins and passwords', async () => {
        const { useCase, info } = setup();

        await useCase.execute({});

        expect(info).toHaveBeenCalledWith(
            { adminId: null, createdCount: 2, count: 2 },
            'Seed passwords claimed',
        );
        expect(JSON.stringify(info.mock.calls)).not.toMatch(/Secret|ivanov|petrov/);
    });
});
