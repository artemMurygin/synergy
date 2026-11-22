import { Injectable } from '@nestjs/common';
import { sql, UniqueIntegrityConstraintViolationError } from 'slonik';
import { z } from 'zod';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { PasswordResetRequestAlreadyOpenError } from '../domain/errors';
import { PasswordResetComment } from '../domain/password-reset-comment';
import { PasswordResetRequest } from '../domain/password-reset-request';
import { PasswordResetRequestStatus } from '../domain/password-reset-request-status';
import { PasswordResetRequestRepositoryPort } from '../domain/ports/password-reset-request-repository.port';

const OPEN_USER_INDEX = 'auth_password_reset_requests_open_user_idx';

const requestRow = z.object({
    id: z.string(),
    user_id: z.string(),
    status: z.string(),
    comment: z.string().nullable(),
    created_at: z.number(),
    last_requested_at: z.number(),
    closed_at: z.number().nullable(),
    closed_by: z.string().nullable(),
});

const COLUMNS = sql.fragment`
    id, user_id, status, comment,
    (extract(epoch FROM created_at) * 1000)::float8 AS created_at,
    (extract(epoch FROM last_requested_at) * 1000)::float8 AS last_requested_at,
    (extract(epoch FROM closed_at) * 1000)::float8 AS closed_at,
    closed_by`;

function toRequest(raw: unknown): PasswordResetRequest {
    const row = requestRow.parse(raw);
    return PasswordResetRequest.restore({
        id: row.id,
        userId: row.user_id,
        status: PasswordResetRequestStatus.of(row.status),
        comment: PasswordResetComment.fromOptional(row.comment ?? undefined),
        createdAt: new Date(row.created_at),
        lastRequestedAt: new Date(row.last_requested_at),
        closedAt: row.closed_at === null ? null : new Date(row.closed_at),
        closedBy: row.closed_by,
    });
}

@Injectable()
export class PasswordResetRequestRepository extends PasswordResetRequestRepositoryPort {
    constructor(private readonly tx: TransactionRunnerPort) {
        super();
    }

    async findOpenByUserIdForUpdate(userId: string): Promise<PasswordResetRequest | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM auth_password_reset_requests
            WHERE user_id = ${userId} AND status = 'open' FOR UPDATE`);
        return row === null ? null : toRequest(row);
    }

    async findByIdForUpdate(id: string): Promise<PasswordResetRequest | null> {
        const row = await this.tx.executor().maybeOne(sql.unsafe`
            SELECT ${COLUMNS} FROM auth_password_reset_requests WHERE id = ${id} FOR UPDATE`);
        return row === null ? null : toRequest(row);
    }

    async save(request: PasswordResetRequest): Promise<void> {
        try {
            await this.tx.executor().query(sql.unsafe`
                INSERT INTO auth_password_reset_requests
                    (id, user_id, status, comment, created_at, last_requested_at, closed_at, closed_by)
                VALUES (${request.id}, ${request.userId}, ${request.status},
                        ${request.comment?.value ?? null},
                        ${sql.timestamp(request.createdAt)},
                        ${sql.timestamp(request.lastRequestedAt)},
                        ${request.closedAt === null ? null : sql.timestamp(request.closedAt)},
                        ${request.closedBy})
                ON CONFLICT (id) DO UPDATE SET
                    status = EXCLUDED.status,
                    comment = EXCLUDED.comment,
                    last_requested_at = EXCLUDED.last_requested_at,
                    closed_at = EXCLUDED.closed_at,
                    closed_by = EXCLUDED.closed_by`);
        } catch (error) {
            if (
                error instanceof UniqueIntegrityConstraintViolationError &&
                error.constraint === OPEN_USER_INDEX
            ) {
                throw new PasswordResetRequestAlreadyOpenError();
            }
            throw error;
        }
    }
}
