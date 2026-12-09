import type { ConfigService } from '@nestjs/config';
import type { ConfigProfile } from './define-module-config';
import type { Env } from './env.schema';

type ProfileEnv = Pick<Env, 'NODE_ENV'> & Partial<Pick<Env, 'APP_ENV'>>;

/**
 * Профиль конфигов модулей. `APP_ENV` (окружение развёртывания, задаёт Helm) важнее `NODE_ENV`:
 * `prod` → `production`, `dev` → `development` — на всех серверах `NODE_ENV=production`, и только `APP_ENV`
 * отличает дев-стенды от прода. Без `APP_ENV` (локально, тесты): `production` → `production`, иначе `development`.
 */
export function configProfile(config: ConfigService<Env, true> | ProfileEnv): ConfigProfile {
    const { nodeEnv, appEnv } =
        'get' in config
            ? {
                  nodeEnv: config.get('NODE_ENV', { infer: true }),
                  // ConfigService.get читает process.env напрямую: пустая строка из Helm не отброшена валидацией.
                  appEnv: config.get('APP_ENV', { infer: true }),
              }
            : { nodeEnv: config.NODE_ENV, appEnv: config.APP_ENV };
    if (appEnv === 'prod') return 'production';
    if (appEnv === 'dev') return 'development';
    return nodeEnv === 'production' ? 'production' : 'development';
}
