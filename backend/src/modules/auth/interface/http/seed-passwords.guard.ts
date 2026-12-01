import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import {
    AccessTokenInvalidError,
    ForbiddenError,
    PasswordChangeRequiredError,
} from '../../domain/errors';
import { AccessTokenService } from '../../domain/ports/access-token-service.port';
import { UserRepository } from '../../domain/ports/user-repository.port';
import { type AuthenticatedRequest } from './decorators';

const BEARER = /^Bearer (.+)$/i;

/** First launch: the route is open while there are no users at all; afterwards only an admin passes. */
@Injectable()
export class SeedPasswordsGuard implements CanActivate {
    constructor(
        private readonly users: UserRepository,
        private readonly tokens: AccessTokenService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        if (!(await this.users.hasAny())) return true;

        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
        if (token === undefined) throw new AccessTokenInvalidError();
        const claims = this.tokens.verify(token);
        if (claims.mcp) throw new PasswordChangeRequiredError();
        if (!claims.rol.includes('admin')) throw new ForbiddenError();
        request.authUser = {
            id: claims.sub,
            sessionId: claims.sid,
            mustChangePassword: claims.mcp,
            roles: claims.rol,
        };
        return true;
    }
}
