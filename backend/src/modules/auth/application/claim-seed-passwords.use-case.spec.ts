import { describe, expect, it, vi } from 'vitest';
import { PinoLogger } from 'nestjs-pino';
import { SeedPasswordsNotFoundError } from '../domain/errors';
import { SeedPasswordVaultPort } from '../domain/ports/seed-password-vault.port';
import type { SeedPasswordBatch } from '../domain/seed-password';
import { ClaimSeedPasswordsUseCase } from './claim-seed-passwords.use-case';

const BATCH: SeedPasswordBatch = {
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:05:00.000Z',
    passwords: [
        { userId: 'u-1', login: 'ivanov', temporaryPassword: 'Secret-1' },
        { userId: 'u-2', login: 'petrov', temporaryPassword: 'Secret-2' },
    ],
};

class FakeVault extends SeedPasswordVaultPort {
    batch: SeedPasswordBatch | null = BATCH;

    store(): Promise<{ total: number }> {
        return Promise.reject(new Error('not used'));
    }

    claim(): Promise<SeedPasswordBatch> {
        const batch = this.batch;
        this.batch = null;
        return batch === null
            ? Promise.reject(new SeedPasswordsNotFoundError())
            : Promise.resolve(batch);
    }
}

function setup(): { useCase: ClaimSeedPasswordsUseCase; info: ReturnType<typeof vi.fn> } {
    const logger = new PinoLogger({});
    const info = vi.fn();
    vi.spyOn(logger, 'info').mockImplementation(info);
    return { useCase: new ClaimSeedPasswordsUseCase(new FakeVault(), logger), info };
}

describe('ClaimSeedPasswordsUseCase', () => {
    it('returns the claimed passwords once', async () => {
        const { useCase } = setup();

        await expect(useCase.execute({ actorId: 'admin-1' })).resolves.toEqual(BATCH);
        await expect(useCase.execute({ actorId: 'admin-1' })).rejects.toBeInstanceOf(
            SeedPasswordsNotFoundError,
        );
    });

    it('logs who claimed and how many, without logins and passwords', async () => {
        const { useCase, info } = setup();

        await useCase.execute({ actorId: 'admin-1' });

        expect(info).toHaveBeenCalledWith(
            { adminId: 'admin-1', count: 2 },
            'Seed passwords claimed',
        );
        expect(JSON.stringify(info.mock.calls)).not.toMatch(/Secret|ivanov|petrov/);
    });
});
