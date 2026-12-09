import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DailyQualityReportRepositoryPort } from '../../domain/ports/daily-quality-report-repository.port';

export interface DeleteQualityReportsInput {
    /** Первая дата формирования (YYYY-MM-DD, включительно). */
    readonly fromDate: string;
    /** Последняя дата формирования (YYYY-MM-DD, включительно). */
    readonly toDate: string;
}

export interface DeleteQualityReportsResult extends DeleteQualityReportsInput {
    readonly deleted: number;
}

/**
 * Удаление сохранённых отчётов за период: например, посчитанных старой формулой. Удалённая дата перестаёт быть
 * базой сравнения, а её отчёт можно сформировать и отправить заново (`run`).
 */
@Injectable()
export class DeleteQualityReportsUseCase {
    constructor(
        private readonly reports: DailyQualityReportRepositoryPort,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(DeleteQualityReportsUseCase.name);
    }

    async execute(input: DeleteQualityReportsInput): Promise<DeleteQualityReportsResult> {
        const deleted = await this.reports.deleteBetween(input.fromDate, input.toDate);
        const result = { fromDate: input.fromDate, toDate: input.toDate, deleted };
        this.logger.warn(result, 'Quality reports deleted manually');
        return result;
    }
}
