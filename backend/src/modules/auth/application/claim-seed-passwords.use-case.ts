import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import {
    AccessTokenInvalidError,
    SeedInputInvalidError,
    SeedPasswordsNotFoundError,
} from '../domain/errors';
import { AdminLock } from '../domain/ports/admin-lock.port';
import { Clock } from '../domain/ports/clock.port';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import { UserRepository } from '../domain/ports/user-repository.port';
import {
    mergeSeedPasswords,
    type SeedPasswordBatch,
    type SeedPasswordEntry,
} from '../domain/seed-password';
import { SeedInputSourcePort } from './seed-input-source.port';
import { collectSeedPasswords } from './seed-users.cli';
import { SeedDirectoryUseCase, type SeedResult, SeedValidationError } from './seed-users.use-case';

@Injectable()
export class ClaimSeedPasswordsUseCase {
    constructor(
        private readonly source: SeedInputSourcePort,
        private readonly seedDirectory: SeedDirectoryUseCase,
        private readonly vault: SeedPasswordVaultPort,
        private readonly users: UserRepository,
        private readonly lock: AdminLock,
        private readonly clock: Clock,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(ClaimSeedPasswordsUseCase.name);
    }

    /** Without an actor the call is the first launch: it is allowed only while there are no users. */
    async execute(input: { actorId?: string }): Promise<SeedPasswordBatch> {
        const result = await this.seed(input.actorId);
        const batch = await this.takeBatch(collectSeedPasswords(result));
        this.logger.info(
            {
                adminId: input.actorId ?? null,
                createdCount: result.users.created.length,
                count: batch.passwords.length,
            },
            'Seed passwords claimed',
        );
        return batch;
    }

    private async seed(actorId: string | undefined): Promise<SeedResult> {
        const seedInput = await this.source.load();
        try {
            return await this.seedDirectory.execute(seedInput, {
                beforeWrite: () => this.lockAndCheckAccess(actorId),
                beforeCommit: (result) => this.storePasswords(result),
            });
        } catch (error: unknown) {
            if (!(error instanceof SeedValidationError)) throw error;
            throw new SeedInputInvalidError({
                reason: `${String(error.problems.length)} validation problems`,
            });
        }
    }

    private async lockAndCheckAccess(actorId: string | undefined): Promise<void> {
        await this.lock.acquire();
        if (actorId === undefined && (await this.users.hasAny())) {
            throw new AccessTokenInvalidError();
        }
    }

    private async storePasswords(result: SeedResult): Promise<void> {
        const entries = collectSeedPasswords(result);
        if (entries.length === 0 || !this.vault.isConfigured()) return;
        await this.vault.store(entries, this.clock.now());
    }

    private async takeBatch(entries: SeedPasswordEntry[]): Promise<SeedPasswordBatch> {
        if (this.vault.isConfigured()) return this.vault.claim();
        if (entries.length === 0) throw new SeedPasswordsNotFoundError();
        return mergeSeedPasswords(null, entries, this.clock.now());
    }
}
