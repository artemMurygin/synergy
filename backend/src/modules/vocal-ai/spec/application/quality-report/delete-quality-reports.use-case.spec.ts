import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { DeleteQualityReportsUseCase } from '../../../application/quality-report/delete-quality-reports.use-case';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { InMemoryDailyQualityReportRepository } from '../../support/quality-report/in-memory-quality-report-doubles';

const report = (date: string): DailyQualityReport =>
    DailyQualityReport.create({
        period: ReportPeriod.forFormation(new Date(`${date}T09:00:00+03:00`)),
        projectId: '515',
        company: QualityScore.fromPercent(50),
        companyCalls: 10,
        departments: [],
    });

describe('DeleteQualityReportsUseCase', () => {
    it('удаляет сохранённые отчёты за даты включительно, остальные не трогает', async () => {
        const repo = new InMemoryDailyQualityReportRepository();
        for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
            repo.seed(report(d));
        }
        const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() };
        const useCase = new DeleteQualityReportsUseCase(repo, logger as unknown as PinoLogger);

        const result = await useCase.execute({ fromDate: '2026-12-08', toDate: '2026-12-09' });

        expect(result).toEqual({ fromDate: '2026-12-08', toDate: '2026-12-09', deleted: 2 });
        expect([...repo.rows.keys()].sort()).toEqual(['2026-12-07', '2026-12-10']);
        expect(logger.warn).toHaveBeenCalledWith(
            { fromDate: '2026-12-08', toDate: '2026-12-09', deleted: 2 },
            'Quality reports deleted manually',
        );
    });

    it('нечего удалять: deleted 0', async () => {
        const repo = new InMemoryDailyQualityReportRepository();
        const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() };
        const useCase = new DeleteQualityReportsUseCase(repo, logger as unknown as PinoLogger);

        const result = await useCase.execute({ fromDate: '2026-12-01', toDate: '2026-12-31' });

        expect(result.deleted).toBe(0);
    });
});
