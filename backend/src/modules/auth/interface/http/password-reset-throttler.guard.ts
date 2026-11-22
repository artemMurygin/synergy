import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { LoginThrottler, passwordResetSubject } from '../../application/login-throttler';
import type { AuthenticatedRequest } from './decorators';
import { clientIp } from './login-throttler.guard';

function loginOf(body: unknown): string {
    if (typeof body !== 'object' || body === null || !('login' in body)) return '';
    return typeof body.login === 'string' ? body.login : '';
}

/** Own key spaces (reset:login:*, reset-ip:*): reset requests and sign-in never block each other. */
@Injectable()
export class PasswordResetThrottlerGuard implements CanActivate {
    constructor(private readonly throttler: LoginThrottler) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const login = loginOf(request.body);
        // Never released: a request that was accepted still counts against the limit.
        await this.throttler.acquire(passwordResetSubject(login), clientIp(request), 'reset-ip');
        return true;
    }
}
