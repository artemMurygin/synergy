import { createHash, timingSafeEqual } from 'node:crypto';
import {
    type CanActivate,
    type ExecutionContext,
    Injectable,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../../../../shared/config/env.schema';

const BEARER = /^Bearer (.+)$/i;

@Injectable()
export class CatalogMcpTokenGuard implements CanActivate {
    constructor(private readonly config: ConfigService<Pick<Env, 'CATALOG_MCP_TOKEN'>, true>) {}

    canActivate(context: ExecutionContext): boolean {
        const expected = this.config.get('CATALOG_MCP_TOKEN', { infer: true });
        if (expected === undefined || expected === '') throw new NotFoundException();

        const request = context.switchToHttp().getRequest<Request>();
        const given = BEARER.exec(request.headers.authorization ?? '')?.[1];
        if (given === undefined || !safeEqual(given, expected)) {
            throw new UnauthorizedException('Invalid catalog MCP token');
        }
        return true;
    }
}

function safeEqual(given: string, expected: string): boolean {
    return timingSafeEqual(sha256(given), sha256(expected));
}

function sha256(value: string): Buffer {
    return createHash('sha256').update(value).digest();
}
