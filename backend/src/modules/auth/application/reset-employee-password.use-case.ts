import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import type { EmployeeView } from '../domain/employee-view';
import {
    EmployeeDismissedError,
    EmployeeNotFoundError,
    OwnPasswordResetForbiddenError,
} from '../domain/errors';
import { AuthSessionRepository } from '../domain/ports/auth-session-repository.port';
import { Clock } from '../domain/ports/clock.port';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { PasswordGenerator } from '../domain/ports/password-generator.port';
import { PasswordHasher } from '../domain/ports/password-hasher.port';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';

export interface ResetEmployeePasswordInput {
    actorId: string;
    userId: string;
}

export interface ResetEmployeePasswordResult {
    employee: EmployeeView;
    /** Shown once; neither stored in plain text nor returned again. */
    temporaryPassword: string;
}

/**
 * Admin reset of an employee's password: a new temporary password, every session revoked,
 * the open reset request (if any) completed. Locks the user, then sessions, then the request.
 */
@Injectable()
export class ResetEmployeePasswordUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly sessions: AuthSessionRepository,
        private readonly requests: PasswordResetRequestRepositoryPort,
        private readonly employees: EmployeeQuery,
        private readonly hasher: PasswordHasher,
        private readonly generator: PasswordGenerator,
        private readonly clock: Clock,
        private readonly tx: TransactionRunnerPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(ResetEmployeePasswordUseCase.name);
    }

    async execute(input: ResetEmployeePasswordInput): Promise<ResetEmployeePasswordResult> {
        const { actorId, userId } = input;
        if (actorId === userId) throw new OwnPasswordResetForbiddenError();

        // Hashing is slow: keep it out of the transaction.
        const temporaryPassword = this.generator.generate();
        const passwordHash = await this.hasher.hash(temporaryPassword);

        const requestId = await this.tx.run(async () => {
            // The user row first, as dismissal, login and password change do: a concurrent
            // dismissal or login either finishes before us or waits until we commit.
            const user = await this.users.findByIdForUpdate(userId);
            if (user === null) throw new EmployeeNotFoundError();
            if (!user.isActive) throw new EmployeeDismissedError();
            await this.sessions.revokeAllForUser(userId);

            const now = this.clock.now();
            user.resetToTemporaryPassword(passwordHash, now);
            await this.users.save(user);

            const request = await this.requests.findOpenByUserIdForUpdate(userId);
            if (request === null) return null;
            request.complete(actorId, now);
            await this.requests.save(request);
            return request.id;
        });

        const employee = await this.employees.findById(userId);
        if (employee === null) throw new EmployeeNotFoundError();
        this.logger.info(
            { adminId: actorId, userId, passwordResetRequestId: requestId },
            'Password reset by admin',
        );
        return { employee, temporaryPassword };
    }
}
