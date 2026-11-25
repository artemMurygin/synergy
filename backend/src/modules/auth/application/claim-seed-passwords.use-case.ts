import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import type { SeedPasswordBatch } from '../domain/seed-password';

@Injectable()
export class ClaimSeedPasswordsUseCase {
    constructor(
        private readonly vault: SeedPasswordVaultPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(ClaimSeedPasswordsUseCase.name);
    }

    async execute(input: { actorId: string }): Promise<SeedPasswordBatch> {
        const batch = await this.vault.claim();
        this.logger.info(
            { adminId: input.actorId, count: batch.passwords.length },
            'Seed passwords claimed',
        );
        return batch;
    }
}
