import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimSeedPasswordsUseCase } from '../../application/claim-seed-passwords.use-case';
import {
    SeedPasswordsCleanupFailedError,
    SeedPasswordsCorruptedError,
    SeedPasswordsNotFoundError,
} from '../../domain/errors';
import type { SeedPasswordBatch } from '../../domain/seed-password';
import { AdminSeedPasswordsController } from './admin-seed-passwords.controller';
import {
    ADMIN_USER_ID,
    type AdminHttpFixture,
    startAdminHttpFixture,
} from './testing/admin-http-fixture';

const claimUseCase = { execute: vi.fn() };

const BATCH: SeedPasswordBatch = {
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:05:00.000Z',
    passwords: [
        {
            userId: 'u-1',
            login: 'ivanov',
            fullName: 'Иванов Иван',
            email: 'ivanov@example.com',
            temporaryPassword: 'Secret-1',
        },
        { userId: 'u-2', login: 'petrov', temporaryPassword: 'Secret-2' },
    ],
};

describe('AdminSeedPasswordsController', () => {
    let fixture: AdminHttpFixture;

    beforeAll(async () => {
        fixture = await startAdminHttpFixture({
            controllers: [AdminSeedPasswordsController],
            providers: [{ provide: ClaimSeedPasswordsUseCase, useValue: claimUseCase }],
        });
    });

    afterAll(async () => {
        await fixture.app.close();
    });

    beforeEach(() => {
        vi.resetAllMocks();
        claimUseCase.execute.mockResolvedValue(BATCH);
    });

    const claim = (headers: Record<string, string> = fixture.bearer()): Promise<Response> =>
        fetch(`${fixture.base}/admin/seed-passwords/claim`, { method: 'POST', headers });

    it('answers 401 without a token', async () => {
        expect((await claim({})).status).toBe(401);
        expect(claimUseCase.execute).not.toHaveBeenCalled();
    });

    it('answers 403 to a non-admin', async () => {
        expect((await claim(fixture.bearer({ roles: ['developer'] }))).status).toBe(403);
        expect(claimUseCase.execute).not.toHaveBeenCalled();
    });

    it('returns the passwords to an admin and forbids caching', async () => {
        const res = await claim();

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('pragma')).toBe('no-cache');
        expect(await res.json()).toEqual({
            createdAt: '2026-11-25T10:00:00.000Z',
            updatedAt: '2026-11-25T10:05:00.000Z',
            count: 2,
            passwords: BATCH.passwords,
        });
        expect(claimUseCase.execute).toHaveBeenCalledWith({ actorId: ADMIN_USER_ID });
    });

    it('answers 404 SEED_PASSWORDS_NOT_FOUND when there is nothing to claim', async () => {
        claimUseCase.execute.mockRejectedValue(new SeedPasswordsNotFoundError());
        const res = await claim();
        expect(res.status).toBe(404);
        expect(await res.json()).toMatchObject({ code: 'SEED_PASSWORDS_NOT_FOUND' });
    });

    it.each([
        ['SEED_PASSWORDS_CORRUPTED', new SeedPasswordsCorruptedError(new Error('bad'))],
        ['SEED_PASSWORDS_CLEANUP_FAILED', new SeedPasswordsCleanupFailedError(new Error('EPERM'))],
    ])('answers 500 %s without passwords', async (code, error) => {
        claimUseCase.execute.mockRejectedValue(error);
        const res = await claim();
        expect(res.status).toBe(500);
        const body = await res.text();
        expect(JSON.parse(body)).toMatchObject({ code, message: 'Internal server error' });
        expect(body).not.toContain('Secret');
    });
});
