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
});
