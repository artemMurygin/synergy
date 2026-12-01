import { randomUUID } from 'node:crypto';
import { chmod, link, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import {
    SeedPasswordsCleanupFailedError,
    SeedPasswordsCorruptedError,
    SeedPasswordsNotFoundError,
} from '../domain/errors';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import {
    mergeSeedPasswords,
    type SeedPasswordBatch,
    type SeedPasswordEntry,
} from '../domain/seed-password';

const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;

const seedPasswordEntrySchema = z
    .object({
        userId: z.string().min(1),
        login: z.string().min(1),
        fullName: z.string().min(1).optional(),
        email: z.string().min(1).optional(),
        temporaryPassword: z.string().min(1),
    })
    .strict();

export const seedPasswordBatchSchema = z
    .object({
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
        passwords: z.array(seedPasswordEntrySchema),
    })
    .strict();

type ParseOutcome = { batch: SeedPasswordBatch } | { problem: string };

function hasErrorCode(error: unknown, code: string): boolean {
    return error instanceof Error && 'code' in error && error.code === code;
}

function toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
}

function parseBatch(content: string): ParseOutcome {
    let json: unknown;
    try {
        json = JSON.parse(content);
    } catch {
        return { problem: 'not valid JSON' };
    }
    const parsed = seedPasswordBatchSchema.safeParse(json);
    if (parsed.success) return { batch: parsed.data };
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`);
    return { problem: `schema mismatch (${problems.join('; ')})` };
}

export class SeedPasswordVault extends SeedPasswordVaultPort {
    private readonly filePath: string | undefined;

    constructor(filePath: string | undefined) {
        super();
        const trimmed = filePath?.trim() ?? '';
        this.filePath = trimmed === '' ? undefined : trimmed;
    }

    isConfigured(): boolean {
        return this.filePath !== undefined;
    }

    async store(entries: readonly SeedPasswordEntry[], now: Date): Promise<{ total: number }> {
        const filePath = this.requirePath();
        const existing = await this.readExisting(filePath);
        const merged = mergeSeedPasswords(existing, entries, now);
        await mkdir(dirname(filePath), { recursive: true, mode: DIRECTORY_MODE });
        const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporaryPath, `${JSON.stringify(merged, null, 2)}\n`, {
                mode: FILE_MODE,
                flag: 'wx',
            });
            await chmod(temporaryPath, FILE_MODE);
            await rename(temporaryPath, filePath);
        } catch (error: unknown) {
            await rm(temporaryPath, { force: true });
            throw error;
        }
        return { total: merged.passwords.length };
    }

    async claim(): Promise<SeedPasswordBatch> {
        if (this.filePath === undefined) throw new SeedPasswordsNotFoundError();
        const filePath = this.filePath;
        const claimedPath = `${filePath}.claim-${randomUUID()}`;
        try {
            await rename(filePath, claimedPath);
        } catch (error: unknown) {
            if (hasErrorCode(error, 'ENOENT')) throw new SeedPasswordsNotFoundError();
            throw error;
        }

        const outcome = parseBatch(await this.readClaimed(filePath, claimedPath));
        if ('problem' in outcome) {
            const keptAt = await this.restore(claimedPath, filePath);
            throw new SeedPasswordsCorruptedError(new Error(outcome.problem), { file: keptAt });
        }
        try {
            await unlink(claimedPath);
        } catch (error: unknown) {
            const keptAt = await this.restore(claimedPath, filePath);
            throw new SeedPasswordsCleanupFailedError(toError(error), { file: keptAt });
        }
        return outcome.batch;
    }

    private requirePath(): string {
        if (this.filePath === undefined) {
            throw new Error('The seed passwords file path is not set');
        }
        return this.filePath;
    }

    private async readExisting(filePath: string): Promise<SeedPasswordBatch | null> {
        let content: string;
        try {
            content = await readFile(filePath, 'utf8');
        } catch (error: unknown) {
            if (hasErrorCode(error, 'ENOENT')) return null;
            throw error;
        }
        const outcome = parseBatch(content);
        if ('problem' in outcome) {
            throw new SeedPasswordsCorruptedError(new Error(outcome.problem), { file: filePath });
        }
        return outcome.batch;
    }

    private async readClaimed(filePath: string, claimedPath: string): Promise<string> {
        try {
            return await readFile(claimedPath, 'utf8');
        } catch (error: unknown) {
            const keptAt = await this.restore(claimedPath, filePath);
            throw new SeedPasswordsCorruptedError(toError(error), { file: keptAt });
        }
    }

    private async restore(claimedPath: string, filePath: string): Promise<string> {
        try {
            await link(claimedPath, filePath);
        } catch {
            return claimedPath;
        }
        try {
            await unlink(claimedPath);
        } catch (error: unknown) {
            throw new SeedPasswordsCleanupFailedError(toError(error), { file: claimedPath });
        }
        return filePath;
    }
}
