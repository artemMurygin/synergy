import { z } from 'zod';
import { Role } from '../domain/role';
import type { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import type { SeedPasswordEntry } from '../domain/seed-password';
import type { SeedInput, SeedResult } from './seed-users.use-case';

const roleName = z.string().refine((role) => Role.ALL.includes(role as Role), 'Unknown role');

const departmentSchema = z
    .object({
        id: z.string().min(1),
        name: z.string().min(1),
        parent: z.string().min(1).optional(),
        head: z.string().min(1).optional(),
    })
    .strict();

const employeeSchema = z
    .object({
        id: z.string().min(1).optional(),
        login: z.string().min(1),
        lastName: z.string().min(1).optional(),
        firstName: z.string().min(1).optional(),
        middleName: z.string().optional(),
        departmentId: z.string().optional(),
        position: z.string().optional(),
        email: z.string().optional(),
        scrmEmployeeId: z.string().optional(),
        password: z.string().min(1).optional(),
        passwordHash: z.string().min(1).optional(),
        mustChangePassword: z.boolean().optional(),
        isActive: z.boolean().optional(),
        roles: z.array(roleName).optional(),
    })
    .strict();

export const seedFileSchema = z
    .object({
        departments: z.array(departmentSchema).default([]),
        users: z.array(employeeSchema),
    })
    .strict();

/** Legacy format (AUTH_SEED_USERS): logins without a profile. */
const legacySchema = z.array(
    z
        .object({
            login: z.string().min(1),
            password: z.string().min(1).optional(),
            roles: z.array(roleName).optional(),
        })
        .strict(),
);

/** Parses the seed file `{departments, users}` or the legacy array of `{login, password?, roles?}`. */
export function parseSeedInput(raw: string): SeedInput {
    const json: unknown = JSON.parse(raw);
    if (Array.isArray(json)) return { departments: [], users: legacySchema.parse(json) };
    return seedFileSchema.parse(json);
}

export interface LoadSeedInputOptions {
    cliFilePath?: string;
    filePath?: string;
    legacyUsers?: string;
    readFile: (path: string) => string;
}

/**
 * Chooses the source: the `--file` argument wins over the environment; otherwise `AUTH_SEED_FILE`
 * or the legacy `AUTH_SEED_USERS`, never both.
 */
export function loadSeedInput(options: LoadSeedInputOptions): SeedInput {
    const cliFilePath = options.cliFilePath?.trim() ?? '';
    if (cliFilePath !== '') return readSeedFile(cliFilePath, options.readFile);
    const filePath = options.filePath?.trim() ?? '';
    const legacy = options.legacyUsers?.trim() ?? '';
    if (filePath !== '' && legacy !== '') {
        throw new Error(
            'AUTH_SEED_FILE and AUTH_SEED_USERS are both set: use only one of them or pass --file',
        );
    }
    if (filePath !== '') return readSeedFile(filePath, options.readFile);
    if (legacy !== '') return parseSeedInput(legacy);
    throw new Error(
        'AUTH_SEED_FILE and AUTH_SEED_USERS are empty: nothing to seed. Set one of them in backend/.env or pass --file.',
    );
}

function readSeedFile(path: string, readFile: (path: string) => string): SeedInput {
    let content: string;
    try {
        content = readFile(path);
    } catch (error) {
        throw new Error(`Cannot read the seed file ${path}: ${(error as Error).message}`, {
            cause: error,
        });
    }
    return parseSeedInput(content);
}

export interface PasswordsFileSummary {
    path: string;
    written: number;
    total: number;
}

export function formatSeedReport(result: SeedResult, passwordsFile?: PasswordsFileSummary): string {
    const lines: string[] = [];
    for (const id of result.departments.created) lines.push(`department created: ${id}`);
    for (const id of result.departments.skipped) lines.push(`department skipped: ${id}`);
    for (const user of result.users.created) {
        lines.push(
            user.generatedPassword === undefined || passwordsFile !== undefined
                ? `created: ${user.login}`
                : `${user.login}\t${user.generatedPassword}`,
        );
    }
    for (const login of result.users.skipped) lines.push(`skipped: ${login}`);
    if (passwordsFile !== undefined) {
        lines.push(
            `passwords written: ${String(passwordsFile.written)} (unclaimed in file: ${String(passwordsFile.total)}) -> ${passwordsFile.path}`,
        );
    }
    return lines.join('\n');
}

const PASSWORDS_OUT_FLAG = '--passwords-out';

export function resolvePasswordsOut(
    args: readonly string[],
    envValue: string | undefined,
): string | undefined {
    const inline = args.find((arg) => arg.startsWith(`${PASSWORDS_OUT_FLAG}=`));
    if (inline !== undefined) return requirePath(inline.slice(PASSWORDS_OUT_FLAG.length + 1));
    const index = args.indexOf(PASSWORDS_OUT_FLAG);
    if (index !== -1) {
        const value = args.at(index + 1) ?? '';
        return requirePath(value.startsWith('--') ? '' : value);
    }
    const fromEnv = envValue?.trim() ?? '';
    return fromEnv === '' ? undefined : fromEnv;
}

function requirePath(raw: string): string {
    const value = raw.trim();
    if (value === '') throw new Error(`${PASSWORDS_OUT_FLAG} needs a file path`);
    return value;
}

export function collectSeedPasswords(result: SeedResult): SeedPasswordEntry[] {
    const entries: SeedPasswordEntry[] = [];
    for (const user of result.users.created) {
        if (user.generatedPassword === undefined) continue;
        entries.push({
            userId: user.userId,
            login: user.login,
            ...(user.fullName === undefined ? {} : { fullName: user.fullName }),
            ...(user.email === undefined ? {} : { email: user.email }),
            temporaryPassword: user.generatedPassword,
        });
    }
    return entries;
}

export interface SeedReportOutput {
    report: string;
    warning?: string;
}

export async function publishSeedReport(options: {
    result: SeedResult;
    passwordsFile?: { path: string; vault: SeedPasswordVaultPort };
    now: Date;
}): Promise<SeedReportOutput> {
    const { result, passwordsFile } = options;
    const entries = collectSeedPasswords(result);
    if (passwordsFile === undefined || entries.length === 0) {
        return { report: formatSeedReport(result) };
    }
    try {
        const { total } = await passwordsFile.vault.store(entries, options.now);
        return {
            report: formatSeedReport(result, {
                path: passwordsFile.path,
                written: entries.length,
                total,
            }),
        };
    } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error);
        return {
            report: formatSeedReport(result),
            warning: `Cannot write the passwords file ${passwordsFile.path}: ${reason}. The generated passwords are printed to stdout instead.`,
        };
    }
}
