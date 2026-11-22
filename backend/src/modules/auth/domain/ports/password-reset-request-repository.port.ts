import type { PasswordResetRequest } from '../password-reset-request';

export abstract class PasswordResetRequestRepositoryPort {
    /** The open request of the employee, locked until the end of the transaction. */
    abstract findOpenByUserIdForUpdate(userId: string): Promise<PasswordResetRequest | null>;
    /** The request of any status, locked until the end of the transaction. */
    abstract findByIdForUpdate(id: string): Promise<PasswordResetRequest | null>;
    /**
     * Inserts or updates the request.
     * @throws PasswordResetRequestAlreadyOpenError when another open request of the employee exists.
     */
    abstract save(request: PasswordResetRequest): Promise<void>;
}
