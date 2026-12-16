import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { PersonalReportRepositoryPort } from '../../domain/ports/personal-report-repository.port';

export interface DeletePersonalReportsInput {
    /** Первая дата формирования (YYYY-MM-DD, включительно). */
    readonly from: string;
    /** Последняя дата формирования (YYYY-MM-DD, включительно). */
    readonly to: string;
    readonly departmentId?: string;
}

export interface DeletePersonalReportsResult {
    readonly from: string;
    readonly to: string;
    readonly deleted: number;
}

/** Удаление сохранённых личных отчётов со снимками: удалённые даты перестают быть базой сравнения. */
@Injectable()
export class DeletePersonalReportsUseCase {
    constructor(
        private readonly reports: PersonalReportRepositoryPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(DeletePersonalReportsUseCase.name);
    }

    async execute(input: DeletePersonalReportsInput): Promise<DeletePersonalReportsResult> {
        if (input.from > input.to) {
            throw new ArgumentInvalidError('Первая дата позже последней');
        }
        const deleted = await this.reports.deleteBetween(input.from, input.to, input.departmentId);
        const result = { from: input.from, to: input.to, deleted };
        this.logger.warn(
            { ...result, departmentId: input.departmentId },
            'Personal reports deleted manually',
        );
        return result;
    }
}
