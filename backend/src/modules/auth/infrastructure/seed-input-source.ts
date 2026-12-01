import { readFile } from 'node:fs/promises';
import { ZodError } from 'zod';
import { SeedInputSourcePort } from '../application/seed-input-source.port';
import { parseSeedInput } from '../application/seed-users.cli';
import type { SeedInput } from '../application/seed-users.use-case';
import { SeedInputInvalidError } from '../domain/errors';

export const DEFAULT_SEED_FILE = 'db/seeds/employees.json';

function describeReadFailure(error: unknown): string {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
    return `cannot read the file (${code})`;
}

function describeParseFailure(error: unknown): string {
    if (!(error instanceof ZodError)) return 'not valid JSON';
    const problems = error.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`);
    return `schema mismatch (${problems.join('; ')})`;
}

export class SeedInputSource extends SeedInputSourcePort {
    private readonly filePath: string;

    constructor(filePath: string | undefined) {
        super();
        const trimmed = filePath?.trim() ?? '';
        this.filePath = trimmed === '' ? DEFAULT_SEED_FILE : trimmed;
    }

    async load(): Promise<SeedInput> {
        const content = await this.read();
        try {
            return parseSeedInput(content);
        } catch (error: unknown) {
            throw new SeedInputInvalidError({ reason: describeParseFailure(error) });
        }
    }

    private async read(): Promise<string> {
        try {
            return await readFile(this.filePath, 'utf8');
        } catch (error: unknown) {
            throw new SeedInputInvalidError({ reason: describeReadFailure(error) });
        }
    }
}
