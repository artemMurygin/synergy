import { Injectable } from '@nestjs/common';
import type { EmployeeView } from '../domain/employee-view';
import { EmployeeNotFoundError } from '../domain/errors';
import { AuthSessionRepository } from '../domain/ports/auth-session-repository.port';
import { Clock } from '../domain/ports/clock.port';
import { EmployeeQuery } from '../domain/ports/employee-query.port';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';
import { ActiveAdminGuard } from './active-admin-guard';

/**
 * Dismisses an employee: deactivation and revocation of every refresh session and the
 * cancellation of the open password reset request in one transaction. Idempotent; refuses to dismiss the last active admin.
 */
@Injectable()
export class DismissEmployeeUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly sessions: AuthSessionRepository,
        private readonly guard: ActiveAdminGuard,
        private readonly employees: EmployeeQuery,
        private readonly requests: PasswordResetRequestRepositoryPort,
        private readonly clock: Clock,
    ) {}

    async execute(userId: string): Promise<EmployeeView> {
        await this.guard.run(async () => {
            const user = await this.users.findById(userId);
            if (user === null) throw new EmployeeNotFoundError();
            if (!user.isActive) return;
            // Sessions first, then the user row: the order of ChangePasswordUseCase, no deadlock.
            await this.sessions.revokeAllForUser(userId);
            await this.users.setActive(userId, false);
            // A dismissed employee has nothing to reset: the open request is cancelled, not closed by an admin.
            const request = await this.requests.findOpenByUserIdForUpdate(userId);
            if (request !== null) {
                request.cancel(this.clock.now());
                await this.requests.save(request);
            }
        });
        const employee = await this.employees.findById(userId);
        if (employee === null) throw new EmployeeNotFoundError();
        return employee;
    }
}
