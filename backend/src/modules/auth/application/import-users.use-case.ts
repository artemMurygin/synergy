import { Injectable } from '@nestjs/common';
import { UserImportInvalidError } from '../domain/errors';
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

    async execute(input: SeedInput, options: { dryRun: boolean }): Promise<UserImportReport> {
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
