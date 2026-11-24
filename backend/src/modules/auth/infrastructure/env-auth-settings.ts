import { Injectable } from '@nestjs/common';
import { AuthSettings } from '../domain/ports/auth-settings.port';
import { AUTH_CONFIG } from '../auth.config';

const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

export function parseTtlMs(raw: string): number {
    const match = /^(\d+)([smhd])$/.exec(raw);
    if (match === null) throw new Error(`Invalid TTL: ${raw}`);
    return Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
}

/** Настройки сессий из AUTH_CONFIG. */
@Injectable()
export class EnvAuthSettings extends AuthSettings {
    readonly refreshTtlMs = parseTtlMs(AUTH_CONFIG.base.refreshTtl);
    readonly refreshGraceMs = AUTH_CONFIG.base.refreshGraceSeconds * 1000;
}
