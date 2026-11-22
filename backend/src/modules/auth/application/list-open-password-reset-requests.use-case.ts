import { Injectable } from '@nestjs/common';
import type { PasswordResetRequestView } from '../domain/password-reset-request-view';
import { PasswordResetRequestQueryPort } from '../domain/ports/password-reset-request-query.port';

export interface PasswordResetRequestListResult {
    items: PasswordResetRequestView[];
    total: number;
    limit: number;
    page: number;
}

/** Open password reset requests for the admin, oldest first; pages count from zero. */
@Injectable()
export class ListOpenPasswordResetRequestsUseCase {
    constructor(private readonly query: PasswordResetRequestQueryPort) {}

    async execute(input: {
        limit: number;
        page: number;
        employeeId?: string;
    }): Promise<PasswordResetRequestListResult> {
        const { items, total } = await this.query.listOpen({
            limit: input.limit,
            offset: input.page * input.limit,
            employeeId: input.employeeId,
        });
        return { items, total, limit: input.limit, page: input.page };
    }
}
