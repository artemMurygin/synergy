import { Injectable } from '@nestjs/common';
import { ZodError } from 'zod';
import { UserImportInvalidError } from '../domain/errors';
import { parseSeedInput } from './seed-users.cli';
import {
    type SeedInput,
    type SeedResult,
    SeedDirectoryUseCase,
    SeedValidationError,
} from './seed-users.use-case';

export interface UserImportReport {
    dryRun: boolean;
    departments: { created: string[]; skipped: string[] };
    users: { created: { userId: string; login: string }[]; skipped: string[] };
}

class DryRunRollback extends Error {
    constructor(readonly result: SeedResult) {
        super('Dry run rollback');
    }
}

@Injectable()
export class ImportUsersUseCase {
    constructor(private readonly seed: SeedDirectoryUseCase) {}

    async execute(body: unknown, options: { dryRun: boolean }): Promise<UserImportReport> {
        const input = this.parse(body);
        const result = await this.load(input, options.dryRun);
        return {
            dryRun: options.dryRun,
            departments: result.departments,
            users: {
                created: result.users.created.map(({ userId, login }) => ({ userId, login })),
                skipped: result.users.skipped,
            },
        };
    }

    private parse(body: unknown): SeedInput {
        try {
            return parseSeedInput(JSON.stringify(body));
        } catch (error: unknown) {
            if (error instanceof ZodError) {
                throw new UserImportInvalidError(
                    error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
                );
            }
            if (error instanceof SyntaxError) {
                throw new UserImportInvalidError(['body: must be a JSON object']);
            }
            throw error;
        }
    }

    private async load(input: SeedInput, isDryRun: boolean): Promise<SeedResult> {
        try {
            return await this.seed.execute(input, {
                beforeCommit: isDryRun
                    ? (result): Promise<void> => Promise.reject(new DryRunRollback(result))
                    : undefined,
            });
        } catch (error: unknown) {
            if (error instanceof DryRunRollback) return error.result;
            if (error instanceof SeedValidationError) {
                throw new UserImportInvalidError(error.problems);
            }
            throw error;
        }
    }
}
