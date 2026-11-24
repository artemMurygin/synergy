import type { ConfigService } from '@nestjs/config';
import type { ConfigProfile } from './define-module-config';
import type { Env } from './env.schema';

/** Профиль по `NODE_ENV`: `production` → `production`; `development` и `test` → `development`. */
export function configProfile(
    config: ConfigService<Env, true> | Pick<Env, 'NODE_ENV'>,
): ConfigProfile {
    const nodeEnv = 'get' in config ? config.get('NODE_ENV', { infer: true }) : config.NODE_ENV;
    return nodeEnv === 'production' ? 'production' : 'development';
}
