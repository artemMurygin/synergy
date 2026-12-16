/* eslint-disable @typescript-eslint/explicit-function-return-type -- test setup helpers */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import { DeletePersonalReportsUseCase } from '../../../application/personal-report/delete-personal-reports.use-case';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import {
    InMemoryPersonalReportRepository,
    makeLogger,
} from '../../support/personal-report/in-memory-personal-report-doubles';

const makeReport = (formedAt: string, departmentId: string): PersonalQualityReport =>
    PersonalQualityReport.create({
        reportDate: formedAt.slice(0, 10),
        department: ReportDepartment.create(departmentId, departmentId),
        headUserId: 'head-1',
        period: ReportPeriod.forFormation(new Date(formedAt)),
        day: ReportDay.forFormation(new Date(formedAt)),
        employees: [
            EmployeeDayResult.create({
                employeeKey: 'a@x',
                fullName: 'Иванова',
                score: QualityScore.fromPercent(88),
                callsPeriod: 10,
                callsDay: 2,
                baseline: null,
                mistakes: [],
                phrasing: 'none',
            }),
        ],
        unlinked: [],
        parts: ['p1'],
    });

const setup = () => {
    const repo = new InMemoryPersonalReportRepository();
    repo.seed(makeReport('2026-12-15T06:00:00Z', 'd1'));
    repo.seed(makeReport('2026-12-16T06:00:00Z', 'd1'));
    repo.seed(makeReport('2026-12-16T06:00:00Z', 'd2'));
    repo.seed(makeReport('2026-12-17T06:00:00Z', 'd1'));
    const useCase = new DeletePersonalReportsUseCase(repo, makeLogger() as unknown as PinoLogger);
    return { repo, useCase };
};

describe('DeletePersonalReportsUseCase', () => {
    it('удаляет отчёты за даты включительно и возвращает их число', async () => {
        const { repo, useCase } = setup();

        const result = await useCase.execute({ from: '2026-12-15', to: '2026-12-16' });

        expect(result).toEqual({ from: '2026-12-15', to: '2026-12-16', deleted: 3 });
        expect([...repo.rows.keys()]).toEqual(['2026-12-17|d1']);
    });

    it('с отделом удаляет только его отчёты', async () => {
        const { repo, useCase } = setup();

        const result = await useCase.execute({
            from: '2026-12-15',
            to: '2026-12-17',
            departmentId: 'd2',
        });

        expect(result.deleted).toBe(1);
        expect(repo.rows.size).toBe(3);
    });

    it('from позже to — ошибка аргумента, ничего не удаляется', async () => {
        const { repo, useCase } = setup();

        await expect(useCase.execute({ from: '2026-12-17', to: '2026-12-15' })).rejects.toThrow(
            ArgumentInvalidError,
        );
        expect(repo.rows.size).toBe(4);
    });

    it('нечего удалять — deleted 0', async () => {
        const { useCase } = setup();
        const result = await useCase.execute({ from: '2026-01-01', to: '2026-01-02' });
        expect(result.deleted).toBe(0);
    });
});
