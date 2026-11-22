import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { AuthSession } from '../domain/auth-session';
import { InvalidCredentialsError } from '../domain/errors';
import { Login } from '../domain/login';
import { AccessTokenService } from '../domain/ports/access-token-service.port';
import { AuthSessionRepository } from '../domain/ports/auth-session-repository.port';
import { AuthSettings } from '../domain/ports/auth-settings.port';
import { Clock } from '../domain/ports/clock.port';
import { PasswordHasher } from '../domain/ports/password-hasher.port';
import { RefreshTokenFactory } from '../domain/ports/refresh-token-factory.port';
import { UserRepository } from '../domain/ports/user-repository.port';
import type { TokenPair } from '../domain/token-pair';
import type { User } from '../domain/user';

@Injectable()
export class LoginUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly sessions: AuthSessionRepository,
        private readonly hasher: PasswordHasher,
        private readonly accessTokens: AccessTokenService,
        private readonly refreshTokens: RefreshTokenFactory,
        private readonly clock: Clock,
        private readonly settings: AuthSettings,
        private readonly tx: TransactionRunnerPort,
    ) {}

    async execute(rawLogin: string, password: string): Promise<TokenPair> {
        const user = await this.findUser(rawLogin);
        if (user === null) {
            await this.hasher.verifyDummy(password);
            throw new InvalidCredentialsError();
        }
        const valid = await this.hasher.verify(user.passwordHash, password);
        if (!valid || !user.canSignIn()) throw new InvalidCredentialsError();

        const now = this.clock.now();
        const issued = this.refreshTokens.issue(
            new Date(now.getTime() + this.settings.refreshTtlMs),
        );
        const session = AuthSession.start({
            id: randomUUID(),
            userId: user.id,
            now,
            firstToken: issued.token,
        });
        const signedIn = await this.tx.run(async () => {
            // The hash was checked without a lock; a reset or dismissal committed since then must
            // win, otherwise a session opened with the old password would outlive the reset.
            const current = await this.users.findByIdForUpdate(user.id);
            if (!this.isUnchanged(user, current)) throw new InvalidCredentialsError();
            await this.sessions.save(session);
            return current;
        });

        const access = this.accessTokens.sign({
            sub: signedIn.id,
            sid: session.id,
            mcp: signedIn.mustChangePassword,
            rol: await this.users.findRoles(signedIn.id),
        });
        return {
            access: access.token,
            expiresIn: access.expiresIn,
            refresh: issued.secret,
            mustChangePassword: signedIn.mustChangePassword,
        };
    }

    private isUnchanged(verified: User, current: User | null): current is User {
        return (
            current !== null &&
            current.canSignIn() &&
            current.passwordHash.value === verified.passwordHash.value
        );
    }

    private async findUser(rawLogin: string): Promise<User | null> {
        let login: Login;
        try {
            login = Login.of(rawLogin);
        } catch {
            return null;
        }
        return this.users.findByLogin(login);
    }
}
