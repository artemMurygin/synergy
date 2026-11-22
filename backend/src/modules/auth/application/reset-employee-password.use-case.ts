import { Injectable, Logger } from '@nestjs/common';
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
 * the open reset request (if any) completed. Locks sessions, then the user, then the request.
 */
@Injectable()
export class ResetEmployeePasswordUseCase {
    private readonly logger = new Logger(ResetEmployeePasswordUseCase.name);

    constructor(
        private readonly users: UserRepository,
        private readonly sessions: AuthSessionRepository,
        private readonly requests: PasswordResetRequestRepositoryPort,
        private readonly employees: EmployeeQuery,
        private readonly hasher: PasswordHasher,
        private readonly generator: PasswordGenerator,
        private readonly clock: Clock,
        private readonly tx: TransactionRunnerPort,
    ) {}

    async execute(input: ResetEmployeePasswordInput): Promise<ResetEmployeePasswordResult> {
        const { actorId, userId } = input;
        if (actorId === userId) throw new OwnPasswordResetForbiddenError();

        // Hashing is slow: keep it out of the transaction.
        const temporaryPassword = this.generator.generate();
        const passwordHash = await this.hasher.hash(temporaryPassword);

        const requestId = await this.tx.run(async () => {
            // Same order as DismissEmployeeUseCase (sessions, then the user) to avoid deadlocks.
            await this.sessions.revokeAllForUser(userId);
            // Row lock: a concurrent dismissal either finishes first (we see is_active=false) or waits.
            const user = await this.users.findByIdForUpdate(userId);
            if (user === null) throw new EmployeeNotFoundError();
            if (!user.isActive) throw new EmployeeDismissedError();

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
        this.logger.log({
            message: 'password reset by admin',
            adminId: actorId,
            employeeId: userId,
            requestId,
        });
        return { employee, temporaryPassword };
    }
}
