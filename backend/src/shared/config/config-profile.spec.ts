import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { configProfile } from './config-profile';
import type { Env } from './env.schema';

describe('configProfile', () => {
    it('production → production', () => {
        expect(configProfile({ NODE_ENV: 'production' })).toBe('production');
    });

    it('development → development', () => {
        expect(configProfile({ NODE_ENV: 'development' })).toBe('development');
    });

    it('test → development', () => {
        expect(configProfile({ NODE_ENV: 'test' })).toBe('development');
    });

    it('принимает ConfigService', () => {
        const config = {
            get: (key: string) => (key === 'NODE_ENV' ? 'production' : undefined),
        } as unknown as ConfigService<Env, true>;
        expect(configProfile(config)).toBe('production');
    });

    describe('APP_ENV — окружение развёртывания важнее NODE_ENV', () => {
        it('APP_ENV=dev → development даже при NODE_ENV=production (дев-стенды)', () => {
            expect(configProfile({ NODE_ENV: 'production', APP_ENV: 'dev' })).toBe('development');
        });

        it('APP_ENV=prod → production', () => {
            expect(configProfile({ NODE_ENV: 'production', APP_ENV: 'prod' })).toBe('production');
        });

        it('без APP_ENV — по NODE_ENV, как раньше', () => {
            expect(configProfile({ NODE_ENV: 'production' })).toBe('production');
            expect(configProfile({ NODE_ENV: 'development', APP_ENV: undefined })).toBe(
                'development',
            );
        });

        it('ConfigService: пустая строка APP_ENV (process.env из Helm) — как отсутствие', () => {
            const config = {
                get: (key: string) =>
                    ({ NODE_ENV: 'production', APP_ENV: '' })[key as 'NODE_ENV' | 'APP_ENV'],
            } as unknown as ConfigService<Env, true>;
            expect(configProfile(config)).toBe('production');
        });

        it('ConfigService: APP_ENV=dev', () => {
            const config = {
                get: (key: string) =>
                    ({ NODE_ENV: 'production', APP_ENV: 'dev' })[key as 'NODE_ENV' | 'APP_ENV'],
            } as unknown as ConfigService<Env, true>;
            expect(configProfile(config)).toBe('development');
        });
    });
});
