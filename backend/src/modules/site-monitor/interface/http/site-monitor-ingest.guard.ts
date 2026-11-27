import { timingSafeEqual } from 'node:crypto';
import {
    type CanActivate,
    type ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../../../../shared/config/env.schema';
import { IngestDisabledError } from '../../domain/errors';

const BEARER = /^Bearer (.+)$/i;

/**
 * Приём монитора: статический Bearer-токен `SITE_MONITOR_INGEST_TOKEN`, без JWT сотрудника.
 * Заголовок Authorization скрыт в логах (`LOG_REDACT_PATHS`); токен нигде не пишется.
 */
@Injectable()
export class SiteMonitorIngestGuard implements CanActivate {
    constructor(private readonly config: ConfigService<Env, true>) {}

    canActivate(context: ExecutionContext): boolean {
        const expected = this.config.get('SITE_MONITOR_INGEST_TOKEN', { infer: true });
        if (expected === undefined || expected === '') throw new IngestDisabledError();

        const request = context.switchToHttp().getRequest<Request>();
        const given = BEARER.exec(request.headers.authorization ?? '')?.[1];
        if (given === undefined || !safeEqual(given, expected)) {
            throw new UnauthorizedException('Invalid ingest token');
        }
        return true;
    }
}

function safeEqual(given: string, expected: string): boolean {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}
