import { Injectable } from '@nestjs/common';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { PasswordResetRequestNotFoundError } from '../domain/errors';
import type { PasswordResetRequestView } from '../domain/password-reset-request-view';
import { Clock } from '../domain/ports/clock.port';
import { PasswordResetRequestQueryPort } from '../domain/ports/password-reset-request-query.port';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';

/**
 * Closes an open request as rejected. The password and the sessions stay as they are and the
 * employee is not notified.
 */
@Injectable()
export class RejectPasswordResetRequestUseCase {
    constructor(
        private readonly requests: PasswordResetRequestRepositoryPort,
        private readonly query: PasswordResetRequestQueryPort,
        private readonly clock: Clock,
        private readonly tx: TransactionRunnerPort,
    ) {}

    async execute(input: {
        actorId: string;
        requestId: string;
    }): Promise<PasswordResetRequestView> {
        await this.tx.run(async () => {
            const request = await this.requests.findByIdForUpdate(input.requestId);
            if (request === null) throw new PasswordResetRequestNotFoundError();
            request.reject(input.actorId, this.clock.now());
            await this.requests.save(request);
        });
        const view = await this.query.findById(input.requestId);
        if (view === null) throw new PasswordResetRequestNotFoundError();
        return view;
    }
}
