import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../../database/postgres/database.constants';
import { SeedDirectoryUseCase } from './application/seed-users.use-case';
import { AuthSeedModule } from './auth-seed.module';
import { AUTH_REDIS } from './auth.tokens';

vi.hoisted(() => {
    // ConfigModule читает backend/.env при импорте модуля; тест не должен зависеть от локального AUTH_SEED_USERS
    process.env.AUTH_SEED_USERS = '';
    // ConfigModule.forRoot валидирует env при импорте модуля, поэтому обязательные переменные нужны до импортов
    if (process.env.POSTGRES_URL === undefined || process.env.POSTGRES_URL === '') {
        process.env.POSTGRES_URL = 'postgresql://user:pass@127.0.0.1:1/none';
    }
    if (process.env.JWT_SECRET === undefined || process.env.JWT_SECRET === '') {
        process.env.JWT_SECRET = 's'.repeat(40);
    }
});

const env: Record<string, string> = {
    POSTGRES_URL: 'postgresql://user:pass@127.0.0.1:1/none',
    JWT_SECRET: 's'.repeat(40),
    LOKI_URL: '',
    NODE_ENV: 'test',
};

describe('AuthSeedModule', () => {
    beforeEach(() => {
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('resolves every dependency of the seed use case without the HTTP application', async () => {
        const moduleRef = await Test.createTestingModule({ imports: [AuthSeedModule] })
            .overrideProvider(PG_POOL)
            .useValue({ end: () => Promise.resolve() })
            .overrideProvider(AUTH_REDIS)
            .useValue({ status: 'end', disconnect: () => undefined })
            .compile();

        expect(moduleRef.get(SeedDirectoryUseCase)).toBeInstanceOf(SeedDirectoryUseCase);
        await moduleRef.close();
    });
});
