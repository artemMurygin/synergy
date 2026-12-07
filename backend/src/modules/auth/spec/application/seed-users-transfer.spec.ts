/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { describe, expect, it } from 'vitest';
import { ProvisionEmployee } from '../../application/provision-employee';
import {
    SeedDirectoryUseCase,
    SeedValidationError,
    type SeedInput,
} from '../../application/seed-users.use-case';
import {
    FakeDepartments,
    FakeProfiles,
    FakeUsers,
    fakeClock,
    fakeHasher,
    fakeTx,
} from '../../application/test-doubles';

const HASH = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

let generated = 0;
const generator = {
    generate: () => {
        generated += 1;
        return `generated-${String(generated)}`;
    },
};

function setup() {
    const users = new FakeUsers();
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
    const useCase = new SeedDirectoryUseCase(
        users,
        profiles,
        departments,
        provision,
        fakeHasher,
        generator,
        fakeClock,
        fakeTx,
    );
    fakeHasher.hash.mockClear();
    fakeHasher.hashGenerated.mockClear();
    return { useCase, users, profiles, departments };
}

const person = (extra: Record<string, unknown> = {}) => ({
    id: ID1,
    login: 'ivan',
    lastName: 'Иванов',
    firstName: 'Иван',
    ...extra,
});

describe('SeedDirectoryUseCase with transferred credentials', () => {
    it('stores the hash as is without hasher, generator or generatedPassword', async () => {
        const { useCase, users } = setup();
        const before = generated;

        const result = await useCase.execute({
            departments: [],
            users: [person({ passwordHash: HASH })],
        });

        expect(users.byId.get(ID1)?.passwordHash.value).toBe(HASH);
        expect(fakeHasher.hash).not.toHaveBeenCalled();
        expect(fakeHasher.hashGenerated).not.toHaveBeenCalled();
        expect(generated).toBe(before);
        expect(result.users.created[0]).not.toHaveProperty('generatedPassword');
    });

    it('applies mustChangePassword and isActive; defaults are true', async () => {
        const { useCase, users } = setup();

        await useCase.execute({
            departments: [],
            users: [
                person({ passwordHash: HASH, mustChangePassword: false, isActive: false }),
                person({ id: ID2, login: 'anna', passwordHash: HASH }),
            ],
        });

        expect(users.byId.get(ID1)?.mustChangePassword).toBe(false);
        expect(users.byId.get(ID1)?.isActive).toBe(false);
        expect(users.byId.get(ID2)?.mustChangePassword).toBe(true);
        expect(users.byId.get(ID2)?.isActive).toBe(true);
    });

    it('applies the flags to legacy entries without a name', async () => {
        const { useCase, users, profiles } = setup();

        await useCase.execute({
            departments: [],
            users: [
                {
                    id: ID1,
                    login: 'old',
                    passwordHash: HASH,
                    mustChangePassword: false,
                    isActive: false,
                },
            ],
        });

        const user = users.byId.get(ID1);
        expect(user?.mustChangePassword).toBe(false);
        expect(user?.isActive).toBe(false);
        expect(user?.passwordHash.value).toBe(HASH);
        expect(profiles.byUserId.size).toBe(0);
    });

    it('keeps the profile of a dismissed employee', async () => {
        const { useCase, profiles } = setup();

        await useCase.execute({
            departments: [],
            users: [person({ passwordHash: HASH, isActive: false })],
        });

        expect(profiles.byUserId.get(ID1)?.name.lastName).toBe('Иванов');
    });

    it('keeps generating a temporary password without password and hash', async () => {
        const { useCase, users } = setup();

        const result = await useCase.execute({ departments: [], users: [person()] });

        expect(result.users.created[0]?.generatedPassword).toBeDefined();
        expect(users.byId.get(ID1)?.mustChangePassword).toBe(true);
    });

    describe('validation problems abort the load', () => {
        async function expectRejected(input: SeedInput, message: RegExp) {
            const s = setup();
            const error = await s.useCase.execute(input).then(
                () => undefined,
                (e: unknown) => e,
            );
            expect(error).toBeInstanceOf(SeedValidationError);
            expect((error as Error).message).toMatch(message);
            expect(s.users.byId.size).toBe(0);
            expect(s.profiles.byUserId.size).toBe(0);
            expect(s.departments.byId.size).toBe(0);
        }

        it('both password and passwordHash', async () => {
            await expectRejected(
                { departments: [], users: [person({ password: 'x', passwordHash: HASH })] },
                /password/,
            );
        });

        it('hash is not argon2id', async () => {
            await expectRejected(
                { departments: [], users: [person({ passwordHash: '$2b$10$abc' })] },
                /argon2id/,
            );
        });

        it('inactive employee of the same file is a department head', async () => {
            await expectRejected(
                {
                    departments: [{ id: 'dev', name: 'Dev', head: ID1 }],
                    users: [person({ passwordHash: HASH, isActive: false, departmentId: 'dev' })],
                },
                /head/,
            );
        });
    });
});
