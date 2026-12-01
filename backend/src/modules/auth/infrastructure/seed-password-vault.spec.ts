import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SeedPasswordsCorruptedError, SeedPasswordsNotFoundError } from '../domain/errors';
import type { SeedPasswordEntry } from '../domain/seed-password';
import { SeedPasswordVault } from './seed-password-vault';

const FIRST = new Date('2026-11-25T10:00:00.000Z');
const SECOND = new Date('2026-11-25T11:00:00.000Z');

const entry = (userId: string): SeedPasswordEntry => ({
    userId,
    login: `login-${userId}`,
    fullName: 'Иванов Иван',
    temporaryPassword: `pw-${userId}`,
});

describe('SeedPasswordVault', () => {
    let directory: string;
    let filePath: string;
    let vault: SeedPasswordVault;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'seed-passwords-'));
        filePath = join(directory, 'nested', 'passwords.json');
        vault = new SeedPasswordVault(filePath);
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it('writes the file with mode 0600 and leaves no temporary files', async () => {
        await expect(vault.store([entry('a')], FIRST)).resolves.toEqual({ total: 1 });

        expect((await stat(filePath)).mode & 0o777).toBe(0o600);
        expect(await readdir(join(directory, 'nested'))).toEqual(['passwords.json']);
        expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
            createdAt: FIRST.toISOString(),
            updatedAt: FIRST.toISOString(),
            passwords: [entry('a')],
        });
    });

    it('merges a second run into the unclaimed passwords', async () => {
        await vault.store([entry('a')], FIRST);
        await expect(vault.store([entry('b')], SECOND)).resolves.toEqual({ total: 2 });
        expect((await stat(filePath)).mode & 0o777).toBe(0o600);

        const claimed = await vault.claim();
        expect(claimed).toEqual({
            createdAt: FIRST.toISOString(),
            updatedAt: SECOND.toISOString(),
            passwords: [entry('a'), entry('b')],
        });
    });

    it('refuses to overwrite a corrupted file', async () => {
        await vault.store([entry('a')], FIRST);
        await writeFile(filePath, '{"broken": ');

        await expect(vault.store([entry('b')], SECOND)).rejects.toBeInstanceOf(
            SeedPasswordsCorruptedError,
        );
        expect(await readFile(filePath, 'utf8')).toBe('{"broken": ');
    });

    it('claim returns the content and deletes the file; a second claim finds nothing', async () => {
        await vault.store([entry('a')], FIRST);

        await expect(vault.claim()).resolves.toMatchObject({ passwords: [entry('a')] });
        expect(await readdir(join(directory, 'nested'))).toEqual([]);
        await expect(vault.claim()).rejects.toBeInstanceOf(SeedPasswordsNotFoundError);
    });

    it('concurrent claims hand the passwords out only once', async () => {
        await vault.store([entry('a')], FIRST);

        const outcomes = await Promise.allSettled([vault.claim(), vault.claim(), vault.claim()]);

        expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
        const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
        expect(rejected).toHaveLength(2);
        for (const outcome of rejected) {
            expect(outcome.reason).toBeInstanceOf(SeedPasswordsNotFoundError);
        }
    });

    it('keeps a corrupted file in place and does not leak its content into the error', async () => {
        await vault.store([entry('a')], FIRST);
        await writeFile(filePath, '{"passwords":[{"temporaryPassword":"leak-me"}]');

        const error: unknown = await vault.claim().catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(SeedPasswordsCorruptedError);
        expect(JSON.stringify(error)).not.toContain('leak-me');
        expect(String(error instanceof Error ? error.cause : '')).not.toContain('leak-me');
        expect(await readdir(join(directory, 'nested'))).toEqual(['passwords.json']);
    });

    it('keeps a file that does not match the schema', async () => {
        await writeFile(join(directory, 'flat.json'), JSON.stringify({ passwords: 'nope' }));
        const flat = new SeedPasswordVault(join(directory, 'flat.json'));

        await expect(flat.claim()).rejects.toBeInstanceOf(SeedPasswordsCorruptedError);
        expect(await readFile(join(directory, 'flat.json'), 'utf8')).toContain('nope');
    });

    it('finds nothing to claim when no path is configured', async () => {
        await expect(new SeedPasswordVault(undefined).claim()).rejects.toBeInstanceOf(
            SeedPasswordsNotFoundError,
        );
        await expect(new SeedPasswordVault('  ').claim()).rejects.toBeInstanceOf(
            SeedPasswordsNotFoundError,
        );
    });

    it('is configured only with a path', () => {
        expect(vault.isConfigured()).toBe(true);
        expect(new SeedPasswordVault(undefined).isConfigured()).toBe(false);
        expect(new SeedPasswordVault('  ').isConfigured()).toBe(false);
    });

    it('needs a path to store', async () => {
        await expect(new SeedPasswordVault(undefined).store([entry('a')], FIRST)).rejects.toThrow(
            /path is not set/,
        );
    });
});
