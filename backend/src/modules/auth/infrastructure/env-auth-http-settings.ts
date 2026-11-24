import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../shared/config/env.schema';
import { LoginThrottlerLimits } from '../application/login-throttler';
import { AuthHttpSettings } from '../interface/auth-http.settings';
import { AUTH_CONFIG } from '../auth.config';

/** Разрешённые Origin — из env (адреса развёртывания). */
@Injectable()
export class EnvAuthHttpSettings extends AuthHttpSettings {
    readonly allowedOrigins: string[];

    constructor(config: ConfigService<Env, true>) {
        super();
        this.allowedOrigins = config.get('AUTH_ALLOWED_ORIGINS', { infer: true });
    }
}

/** Лимиты попыток входа — из AUTH_CONFIG. */
@Injectable()
export class EnvLoginThrottlerLimits extends LoginThrottlerLimits {
    readonly maxAttempts = AUTH_CONFIG.base.loginMaxAttempts;
    readonly windowMs = AUTH_CONFIG.base.loginWindowMinutes * 60_000;
}
