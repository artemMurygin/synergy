import { describe, expect, it, vi } from 'vitest';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import type { SeedPasswordBatch, SeedPasswordEntry } from '../domain/seed-password';
import {
    collectSeedPasswords,
    formatSeedReport,
    loadSeedInput,
    parseSeedInput,
    publishSeedReport,
    resolvePasswordsOut,
} from './seed-users.cli';
import type { SeedResult } from './seed-users.use-case';

describe('parseSeedInput: file format', () => {
    it('parses an object with departments and users', () => {
        const input = parseSeedInput(
            JSON.stringify({
                departments: [
                    { id: 'dev', name: 'Разработка', head: 'ivan' },
                    { id: 'qa', name: 'QA' },
                ],
                users: [
                    {
                        login: 'ivan',
                        lastName: 'Иванов',
                        firstName: 'Иван',
                        middleName: 'Петрович',
                        departmentId: 'dev',
                        position: 'Тимлид',
                        email: 'ivan@example.com',
                        scrmEmployeeId: 'scrm-1',
                        password: 'Temp-pass-1',
                        roles: ['admin'],
                    },
                ],
            }),
        );

        expect(input.departments).toEqual([
            { id: 'dev', name: 'Разработка', head: 'ivan' },
            { id: 'qa', name: 'QA' },
        ]);
        expect(input.users[0]).toMatchObject({
            login: 'ivan',
            lastName: 'Иванов',
            departmentId: 'dev',
            roles: ['admin'],
        });
    });

    it('allows a file without departments', () => {
        const input = parseSeedInput('{"users":[{"login":"a","lastName":"А","firstName":"Б"}]}');

        expect(input.departments).toEqual([]);
        expect(input.users).toHaveLength(1);
    });

    it('rejects an empty name (a half-filled name is checked by the seed)', () => {
        expect(() => parseSeedInput('{"users":[{"login":"a","lastName":""}]}')).toThrow();
    });

    it('rejects an unknown role, a wrong type and unknown keys', () => {
        const user = { login: 'a', lastName: 'А', firstName: 'Б' };
        expect(() =>
            parseSeedInput(JSON.stringify({ users: [{ ...user, roles: ['root'] }] })),
        ).toThrow();
        expect(() =>
            parseSeedInput(JSON.stringify({ users: [{ ...user, roles: 'admin' }] })),
        ).toThrow();
        expect(() =>
            parseSeedInput(JSON.stringify({ users: [{ ...user, lastNme: 'x' }] })),
        ).toThrow();
        expect(() => parseSeedInput('{"departments":[{"name":"x"}],"users":[]}')).toThrow();
    });

    it('rejects the manager field of an employee (managers follow from departments)', () => {
        const user = { login: 'a', lastName: 'А', firstName: 'Б' };
        expect(() =>
            parseSeedInput(JSON.stringify({ users: [{ ...user, manager: 'ivan' }] })),
        ).toThrow(/manager/);
    });

    it('rejects malformed input', () => {
        expect(() => parseSeedInput('{')).toThrow();
        expect(() => parseSeedInput('42')).toThrow();
        expect(() => parseSeedInput('{"departments":[]}')).toThrow();
    });
});

describe('parseSeedInput: legacy array', () => {
    it('parses logins with optional password and roles as users without profile', () => {
        expect(
            parseSeedInput('[{"login":"a"},{"login":"b","password":"p","roles":["developer"]}]'),
        ).toEqual({
            departments: [],
            users: [{ login: 'a' }, { login: 'b', password: 'p', roles: ['developer'] }],
        });
    });

    it('rejects an unknown role and malformed entries', () => {
        expect(() => parseSeedInput('[{"login":"a","roles":["root"]}]')).toThrow();
        expect(() => parseSeedInput('[{"login":"a","roles":"developer"}]')).toThrow();
        expect(() => parseSeedInput('[{"password":"p"}]')).toThrow();
    });
});

describe('loadSeedInput', () => {
    const files: Partial<Record<string, string>> = {
        '/seed.json': '{"users":[{"login":"f","lastName":"Ф","firstName":"Ф"}]}',
    };
    const readFile = (path: string): string => {
        const content = files[path];
        if (content === undefined) throw new Error(`ENOENT: ${path}`);
        return content;
    };

    it('reads the file by path', () => {
        const input = loadSeedInput({ filePath: '/seed.json', readFile });

        expect(input.users.map((u) => u.login)).toEqual(['f']);
    });

    it('reads the legacy variable when no file is given', () => {
        const input = loadSeedInput({ legacyUsers: '[{"login":"old"}]', readFile });

        expect(input.users).toEqual([{ login: 'old' }]);
    });

    it('fails when both the file and AUTH_SEED_USERS are set', () => {
        expect(() =>
            loadSeedInput({ filePath: '/seed.json', legacyUsers: '[{"login":"old"}]', readFile }),
        ).toThrow(/AUTH_SEED_FILE.*AUTH_SEED_USERS/);
    });

    it('prefers the --file argument over AUTH_SEED_FILE and AUTH_SEED_USERS', () => {
        const input = loadSeedInput({
            cliFilePath: '/seed.json',
            filePath: '/missing.json',
            legacyUsers: '[{"login":"old"}]',
            readFile,
        });

        expect(input.users.map((u) => u.login)).toEqual(['f']);
    });

    it('reads the --file argument when no variables are set', () => {
        const input = loadSeedInput({ cliFilePath: '/seed.json', readFile });

        expect(input.users.map((u) => u.login)).toEqual(['f']);
    });

    it('falls back to the variables when the --file argument is blank', () => {
        const input = loadSeedInput({ cliFilePath: '  ', filePath: '/seed.json', readFile });

        expect(input.users.map((u) => u.login)).toEqual(['f']);
        expect(() =>
            loadSeedInput({
                cliFilePath: ' ',
                filePath: '/seed.json',
                legacyUsers: '[{"login":"old"}]',
                readFile,
            }),
        ).toThrow(/AUTH_SEED_FILE.*AUTH_SEED_USERS/);
    });

    it('fails with the path when the --file argument cannot be read', () => {
        expect(() =>
            loadSeedInput({
                cliFilePath: '/missing.json',
                legacyUsers: '[{"login":"old"}]',
                readFile,
            }),
        ).toThrow(/missing\.json/);
    });

    it('fails when there is nothing to load', () => {
        expect(() => loadSeedInput({ readFile })).toThrow(/nothing to seed/);
        expect(() => loadSeedInput({ filePath: ' ', legacyUsers: '  ', readFile })).toThrow(
            /nothing to seed/,
        );
    });

    it('fails with the path when the file cannot be read', () => {
        expect(() => loadSeedInput({ filePath: '/missing.json', readFile })).toThrow(
            /missing\.json/,
        );
    });
});

describe('formatSeedReport', () => {
    it('prints departments, generated passwords and skipped records', () => {
        const text = formatSeedReport({
            departments: { created: ['dev'], skipped: ['qa'] },
            users: {
                created: [
                    { userId: 'u-a', login: 'a', generatedPassword: 'pw1' },
                    { userId: 'u-b', login: 'b' },
                ],
                skipped: ['c'],
            },
        });

        expect(text).toContain('department created: dev');
        expect(text).toContain('department skipped: qa');
        expect(text).toContain('a\tpw1');
        expect(text).toContain('created: b');
        expect(text).toContain('skipped: c');
    });
});

const SEEDED: SeedResult = {
    departments: { created: [], skipped: [] },
    users: {
        created: [
            {
                userId: 'u-1',
                login: 'ivanov',
                fullName: 'Иванов Иван',
                email: 'ivanov@example.com',
                generatedPassword: 'Secret-1',
            },
            { userId: 'u-2', login: 'petrov', generatedPassword: 'Secret-2' },
            { userId: 'u-3', login: 'given', fullName: 'Данный Пароль' },
        ],
        skipped: ['old'],
    },
};

class RecordingVault extends SeedPasswordVaultPort {
    readonly stored: SeedPasswordEntry[][] = [];
    failure: Error | undefined;

    isConfigured(): boolean {
        return true;
    }

    store(entries: readonly SeedPasswordEntry[]): Promise<{ total: number }> {
        if (this.failure !== undefined) return Promise.reject(this.failure);
        this.stored.push([...entries]);
        return Promise.resolve({ total: entries.length + 5 });
    }

    claim(): Promise<SeedPasswordBatch> {
        return Promise.reject(new Error('not used'));
    }
}

describe('resolvePasswordsOut', () => {
    it('takes the separate and the inline flag', () => {
        expect(resolvePasswordsOut(['--passwords-out', '/run/p.json'], undefined)).toBe(
            '/run/p.json',
        );
        expect(resolvePasswordsOut(['--file', 'a.json', '--passwords-out=/run/p.json'], '')).toBe(
            '/run/p.json',
        );
    });

    it('prefers the flag over AUTH_SEED_PASSWORDS_FILE and falls back to it', () => {
        expect(resolvePasswordsOut(['--passwords-out', '/cli.json'], '/env.json')).toBe(
            '/cli.json',
        );
        expect(resolvePasswordsOut(['--file', 'a.json'], ' /env.json ')).toBe('/env.json');
    });

    it('is undefined when neither the flag nor the variable is set', () => {
        expect(resolvePasswordsOut([], undefined)).toBeUndefined();
        expect(resolvePasswordsOut(['--file', 'a.json'], '  ')).toBeUndefined();
    });

    it.each([[['--passwords-out']], [['--passwords-out=']], [['--passwords-out', '--file', 'a']]])(
        'fails without a path: %j',
        (args) => {
            expect(() => resolvePasswordsOut(args, '/env.json')).toThrow(/needs a file path/);
        },
    );
});

describe('collectSeedPasswords', () => {
    it('keeps only the created users with a generated password', () => {
        expect(collectSeedPasswords(SEEDED)).toEqual([
            {
                userId: 'u-1',
                login: 'ivanov',
                fullName: 'Иванов Иван',
                email: 'ivanov@example.com',
                temporaryPassword: 'Secret-1',
            },
            { userId: 'u-2', login: 'petrov', temporaryPassword: 'Secret-2' },
        ]);
    });
});

describe('publishSeedReport', () => {
    const now = new Date('2026-11-25T10:00:00.000Z');

    it('prints the passwords when no file is given', async () => {
        const output = await publishSeedReport({ result: SEEDED, now });
        expect(output.report).toContain('ivanov\tSecret-1');
        expect(output.warning).toBeUndefined();
    });

    it('writes the passwords to the file and prints only their count and the path', async () => {
        const vault = new RecordingVault();
        const output = await publishSeedReport({
            result: SEEDED,
            passwordsFile: { path: '/run/p.json', vault },
            now,
        });

        expect(vault.stored).toEqual([collectSeedPasswords(SEEDED)]);
        expect(output.report).not.toContain('Secret-1');
        expect(output.report).not.toContain('Secret-2');
        expect(output.report).toContain('created: ivanov');
        expect(output.report).toContain(
            'passwords written: 2 (unclaimed in file: 7) -> /run/p.json',
        );
    });

    it('does not touch the file when no password was generated', async () => {
        const vault = new RecordingVault();
        const store = vi.spyOn(vault, 'store');
        const output = await publishSeedReport({
            result: { ...SEEDED, users: { created: [], skipped: ['old'] } },
            passwordsFile: { path: '/run/p.json', vault },
            now,
        });
        expect(store).not.toHaveBeenCalled();
        expect(output.report).toBe('skipped: old');
    });

    it('falls back to stdout with a warning when the file cannot be written', async () => {
        const vault = new RecordingVault();
        vault.failure = new Error('EACCES');
        const output = await publishSeedReport({
            result: SEEDED,
            passwordsFile: { path: '/run/p.json', vault },
            now,
        });
        expect(output.report).toContain('ivanov\tSecret-1');
        expect(output.warning).toMatch(/Cannot write the passwords file \/run\/p\.json: EACCES/);
    });
});

describe('parseSeedInput: a user without a profile', () => {
    it('accepts an export entry without a name', () => {
        const input = parseSeedInput(
            JSON.stringify({
                users: [
                    {
                        id: 'u1',
                        login: 'legacy',
                        passwordHash: '$argon2id$x',
                        mustChangePassword: true,
                        isActive: true,
                        roles: [],
                    },
                ],
            }),
        );

        expect(input.users[0]?.login).toBe('legacy');
    });
});
