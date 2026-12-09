import { Injectable } from '@nestjs/common';
import { HhAccessTokenPort } from '../domain/ports/hh-access-token.port';
import { RecruitingAccessPort } from '../domain/ports/recruiting-access.port';
import { RecruitingAccessDeniedError, RecruitingNotConfiguredError } from './errors';

/** Вызывается первым в каждом use case инструментов: право читается свежо на каждый вызов. */
@Injectable()
export class RecruitingPermissionGuard {
    constructor(
        private readonly access: RecruitingAccessPort,
        private readonly token: HhAccessTokenPort,
    ) {}

    async ensureCanScreen(userId: string): Promise<void> {
        if (!(await this.access.canScreen(userId))) throw new RecruitingAccessDeniedError();
        const token = this.token.getAccessToken();
        if (token === null || token.trim() === '') throw new RecruitingNotConfiguredError();
    }
}
