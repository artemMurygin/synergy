import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { DomainEventPublisherPort } from '../../../shared/ddd';
import { PasswordResetRequestedEvent } from '../contracts/password-reset-requested.event';
import { PasswordResetRequestAlreadyOpenError } from '../domain/errors';
import { InvalidLoginError, Login } from '../domain/login';
import { PasswordResetComment } from '../domain/password-reset-comment';
import { PasswordResetRequest } from '../domain/password-reset-request';
import { Clock } from '../domain/ports/clock.port';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';
import { UserRepository } from '../domain/ports/user-repository.port';

/**
 * Records an employee's request to reset the password. Never tells the caller whether the login
 * exists: an unknown, dismissed or malformed login is a silent no-op. A repeated request touches
 * the open one; only a newly opened request publishes an event.
 */
@Injectable()
export class SubmitPasswordResetRequestUseCase {
    constructor(
        private readonly users: UserRepository,
        private readonly requests: PasswordResetRequestRepositoryPort,
        private readonly transactions: TransactionRunnerPort,
        private readonly events: DomainEventPublisherPort,
        private readonly clock: Clock,
    ) {}

    async execute(input: { login: string; comment?: string }): Promise<void> {
        const comment = PasswordResetComment.fromOptional(input.comment);
        let login: Login;
        try {
            login = Login.of(input.login);
        } catch (error) {
            if (error instanceof InvalidLoginError) return;
            throw error;
        }
        const found = await this.users.findByLogin(login);
        if (found === null) return;

        await this.transactions.run(async () => {
            // Under the user row lock, so a concurrent dismissal either cancels this request
            // afterwards or commits first and leaves nothing to open or announce.
            const user = await this.users.findByIdForUpdate(found.id);
            if (user?.isActive !== true) return;
            const open = await this.requests.findOpenByUserIdForUpdate(user.id);
            if (open !== null) {
                await this.touch(open, comment);
                return;
            }
            const now = this.clock.now();
            const request = PasswordResetRequest.open({
                id: randomUUID(),
                userId: user.id,
                comment,
                now,
            });
            try {
                // A savepoint: the unique violation must not abort the surrounding transaction.
                await this.transactions.savepoint(() => this.requests.save(request));
            } catch (error) {
                if (!(error instanceof PasswordResetRequestAlreadyOpenError)) throw error;
                const winner = await this.requests.findOpenByUserIdForUpdate(user.id);
                if (winner === null) throw error;
                await this.touch(winner, comment);
                return;
            }
            await this.events.publish([
                new PasswordResetRequestedEvent({
                    aggregateId: request.id,
                    requestId: request.id,
                    userId: user.id,
                    requestedAt: now.toISOString(),
                }),
            ]);
        });
    }

    private async touch(
        request: PasswordResetRequest,
        comment: PasswordResetComment | null,
    ): Promise<void> {
        request.touch(comment, this.clock.now());
        await this.requests.save(request);
    }
}
