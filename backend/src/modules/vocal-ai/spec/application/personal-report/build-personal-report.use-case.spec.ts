/* eslint-disable @typescript-eslint/explicit-function-return-type -- test setup helpers */
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { BuildPersonalReportUseCase } from '../../../application/personal-report/build-personal-report.use-case';
import { MistakePhrasingNotConfiguredError } from '../../../application/personal-report/mistake-phrasing.port';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import type { OrgEmployee } from '../../../domain/analytics/org-snapshot';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { PersonalQualityReport } from '../../../domain/personal-report/personal-quality-report';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import {
    FakeEmployeeMistakesQuery,
    FakeEmployeeScoreQuery,
    FakeKnownEmployeeKeys,
    FakeMistakePhrasing,
    FakeOrgStructure,
    InMemoryPersonalReportRepository,
    makeLogger,
    makeOrgSnapshot,
    makePersonalReportSettings,
} from '../../support/personal-report/in-memory-personal-report-doubles';

const FORMED_AT = new Date('2026-12-16T06:00:00Z'); // 16 декабря 09:00 МСК, вчера — 15-е

const emp = (
    userId: string,
    fullName: string,
    email: string | null,
    extra: Partial<OrgEmployee> = {},
): OrgEmployee => ({
    userId,
    fullName,
    email,
    departmentId: 'd1',
    isActive: true,
    ...extra,
});

const setup = (settings: Partial<PersonalReportSettingsPort> = {}) => {
    const org = new FakeOrgStructure(
        makeOrgSnapshot(
            [
                { id: 'd1', name: 'ОП 3', headUserId: 'head-1', parentId: null },
                { id: 'd2', name: 'ОП 4', headUserId: null, parentId: null },
            ],
            [
                emp('head-1', 'Руководитель Р', 'Head@X'),
                emp('u1', 'Иванова Анна', 'a@x'),
                emp('u2', 'Петров Сергей', 'b@x'),
                emp('u3', 'Сидоров Павел', 'c@x'),
                emp('u4', 'Козлов Олег', null),
                emp('u5', 'Призрак Иван', 'ghost@x'),
                emp('u6', 'Уволен Иван', null, { isActive: false }),
                emp('u7', 'Чужой Отдел', 'other@x', { departmentId: 'd2' }),
            ],
        ),
    );
    const scores = new FakeEmployeeScoreQuery();
    scores.rows = [
        { employeeKey: 'a@x', percent: 88.4, callsPeriod: 50, callsDay: 5 },
        { employeeKey: 'b@x', percent: 79.4, callsPeriod: 40, callsDay: 3 },
        { employeeKey: 'c@x', percent: 70, callsPeriod: 20, callsDay: 0 },
        { employeeKey: 'other@x', percent: 99, callsPeriod: 20, callsDay: 4 },
    ];
    const mistakes = new FakeEmployeeMistakesQuery();
    const known = new FakeKnownEmployeeKeys();
    known.known = new Set(['head@x', 'a@x', 'b@x', 'c@x']);
    const repo = new InMemoryPersonalReportRepository();
    const phrasing = new FakeMistakePhrasing();
    const logger = makeLogger();
    const useCase = new BuildPersonalReportUseCase(
        org,
        known,
        scores,
        mistakes,
        repo,
        phrasing,
        makePersonalReportSettings(settings),
        logger as unknown as PinoLogger,
    );
    return { org, scores, mistakes, known, repo, phrasing, logger, useCase };
};

const mistakeRow = (employeeKey: string, metricId: string, title: string, count: number) => ({
    employeeKey,
    metricId,
    title,
    count,
    reasons: [`пояснение ${metricId}`],
});

describe('BuildPersonalReportUseCase', () => {
    it('берёт прямых сотрудников отдела с нормализованным email, оценки только с callsDay >= 1', async () => {
        const { useCase, scores } = setup();
        const { report } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: true,
        });

        expect(scores.calls[0]?.emails).toEqual(['head@x', 'a@x', 'b@x', 'c@x', 'ghost@x']);
        expect(scores.calls[0]?.projectId).toBe('515');
        expect(report.employees.map((e) => e.employeeKey)).toEqual(['a@x', 'b@x']);
        expect(report.employees[0]?.score.tenths).toBe(884);
        expect(report.employees[0]?.callsDay).toBe(5);
        expect(report.reportDate).toBe('2026-12-16');
        expect(report.headUserId).toBe('head-1');
        expect(report.status).toBe('pending');
        expect(report.parts.length).toBeGreaterThan(0);
        expect(report.parts.join('\n')).toContain('Иванова Анна');
    });

    it('несвязанные: нет email и email не встречается в звонках проекта', async () => {
        const { useCase, known } = setup();
        const { report } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: false,
        });

        expect(report.unlinked).toEqual([
            { id: 'u4', name: 'Козлов Олег', reason: 'no_email' },
            { id: 'u5', name: 'Призрак Иван', reason: 'email_not_in_calls' },
        ]);
        expect(known.calls[0]?.projectId).toBe('515');
        expect(report.parts.join('\n')).toContain('Нет в отчёте');
    });

    it('база сравнения берётся из репозитория: месяц отчёта, строго раньше даты', async () => {
        const { useCase, repo } = setup();
        repo.seed(
            PersonalQualityReport.create({
                reportDate: '2026-12-12',
                department: ReportDepartment.create('d9', 'Другой отдел'),
                headUserId: 'h',
                period: ReportPeriod.forFormation(new Date('2026-12-12T06:00:00Z')),
                day: ReportDay.forFormation(new Date('2026-12-12T06:00:00Z')),
                employees: [
                    EmployeeDayResult.create({
                        employeeKey: 'a@x',
                        fullName: 'Иванова Анна',
                        score: QualityScore.fromPercent(87.2),
                        callsPeriod: 10,
                        callsDay: 2,
                        baseline: null,
                        mistakes: [],
                        phrasing: 'none',
                    }),
                ],
                unlinked: [],
                parts: ['x'],
            }),
        );
        const { report } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: false,
        });

        const a = report.employees.find((e) => e.employeeKey === 'a@x');
        expect(a?.baseline?.date).toBe('2026-12-12');
        expect(a?.deltaTenths).toBe(884 - 872);
        expect(report.employees.find((e) => e.employeeKey === 'b@x')?.baseline).toBeNull();
    });

    it('ошибки: топ по частоте, LLM только для сотрудников с ошибками, анонимный вход', async () => {
        const { useCase, mistakes, phrasing } = setup({ maxMistakes: 2 });
        mistakes.rows = [
            mistakeRow('a@x', 'm1', 'Бюджет', 5),
            mistakeRow('a@x', 'm2', 'Следующий шаг', 3),
            mistakeRow('a@x', 'm3', 'Приветствие', 1),
        ];
        const { report, debug } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: true,
        });

        expect(phrasing.phrase).toHaveBeenCalledTimes(1);
        const input = phrasing.inputs[0];
        expect(input.items.map((i) => i.criterionId)).toEqual(['m1', 'm2']);
        expect(input.items[0]).toMatchObject({
            count: 5,
            totalCalls: 5,
            reasons: ['пояснение m1'],
        });
        expect(JSON.stringify(input)).not.toMatch(/Иванова|a@x/);

        const a = report.employees.find((e) => e.employeeKey === 'a@x');
        expect(a?.phrasing).toBe('llm');
        expect(a?.mistakes.map((m) => m.text)).toEqual(['текст m1', 'текст m2']);
        const b = report.employees.find((e) => e.employeeKey === 'b@x');
        expect(b?.phrasing).toBe('none');
        expect(b?.mistakes).toEqual([]);

        expect(debug).toHaveLength(1);
        expect(JSON.stringify(debug[0]?.input)).not.toMatch(/Иванова|a@x/);
        expect(debug[0]?.output?.items).toHaveLength(2);
        expect(debug[0]?.rejected).toEqual([]);
    });

    it('отбрасывает лишний критерий и слишком длинный текст: название критерия', async () => {
        const { useCase, mistakes, phrasing } = setup({ mistakeTextMaxChars: 10 });
        mistakes.rows = [mistakeRow('a@x', 'm1', 'Бюджет', 5), mistakeRow('a@x', 'm2', 'Шаг', 3)];
        phrasing.handler = () => ({
            items: [
                { criterionId: 'm1', text: 'коротко' },
                { criterionId: 'm2', text: 'очень длинная формулировка' },
                { criterionId: 'zzz', text: 'лишний' },
            ],
        });
        const { report, debug } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: true,
        });

        const a = report.employees.find((e) => e.employeeKey === 'a@x');
        expect(a?.mistakes.map((m) => m.text)).toEqual(['коротко', null]);
        expect(a?.mistakes[1]?.displayText).toBe('Шаг');
        expect(debug[0]?.rejected.map((r) => r.criterionId)).toEqual(['m2', 'zzz']);
    });

    it('сбой LLM у сотрудника: фолбэк у него, остальные не затронуты', async () => {
        const { useCase, mistakes, phrasing, logger } = setup();
        mistakes.rows = [mistakeRow('a@x', 'm1', 'Бюджет', 5), mistakeRow('b@x', 'm2', 'Шаг', 2)];
        phrasing.handler = (input) => {
            if (input.items[0]?.criterionId === 'm1') throw new Error('boom');
            return { items: [{ criterionId: 'm2', text: 'не фиксирует шаг' }] };
        };
        const { report } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: true,
        });

        const a = report.employees.find((e) => e.employeeKey === 'a@x');
        const b = report.employees.find((e) => e.employeeKey === 'b@x');
        expect(a?.phrasing).toBe('fallback');
        expect(a?.mistakes.map((m) => m.displayText)).toEqual(['Бюджет']);
        expect(b?.phrasing).toBe('llm');
        expect(logger.warn).toHaveBeenCalled();
    });

    it('LLM не вызывается при llm=false, enabled=false и без настройки: фолбэк', async () => {
        for (const variant of ['off', 'disabled', 'not_configured'] as const) {
            const s = setup(
                variant === 'disabled'
                    ? { llm: { model: 'm', timeoutMs: 1000, concurrency: 4, enabled: false } }
                    : {},
            );
            s.mistakes.rows = [mistakeRow('a@x', 'm1', 'Бюджет', 5)];
            if (variant === 'not_configured') {
                s.phrasing.handler = () => {
                    throw new MistakePhrasingNotConfiguredError('no key');
                };
            }
            const { report } = await s.useCase.execute({
                departmentId: 'd1',
                formedAt: FORMED_AT,
                llm: variant !== 'off',
            });
            const a = report.employees.find((e) => e.employeeKey === 'a@x');
            expect(a?.phrasing).toBe('fallback');
            expect(a?.mistakes.map((m) => m.displayText)).toEqual(['Бюджет']);
            if (variant !== 'not_configured') expect(s.phrasing.phrase).not.toHaveBeenCalled();
        }
    });

    it('ограничивает параллельность LLM значением llm.concurrency', async () => {
        const { useCase, mistakes, phrasing, scores, known, org } = setup({
            llm: { model: 'm', timeoutMs: 30_000, concurrency: 2, enabled: true },
        });
        const keys = ['e1@x', 'e2@x', 'e3@x', 'e4@x', 'e5@x'];
        org.snap = makeOrgSnapshot(
            [{ id: 'd1', name: 'ОП 3', headUserId: 'head-1', parentId: null }],
            keys.map((k, i) => emp(`x${String(i)}`, `Сотрудник ${k}`, k)),
        );
        scores.rows = keys.map((k) => ({
            employeeKey: k,
            percent: 80,
            callsPeriod: 5,
            callsDay: 2,
        }));
        known.known = new Set(keys);
        mistakes.rows = keys.map((k) => mistakeRow(k, 'm1', 'Бюджет', 1));
        phrasing.delayMs = 15;
        await useCase.execute({ departmentId: 'd1', formedAt: FORMED_AT, llm: true });

        expect(phrasing.phrase).toHaveBeenCalledTimes(5);
        expect(phrasing.maxInFlight).toBe(2);
    });

    it('нет оценённых звонков вчера: отчёт skipped no_calls без сотрудников и частей', async () => {
        const { useCase, scores } = setup();
        scores.rows = [];
        const { report } = await useCase.execute({
            departmentId: 'd1',
            formedAt: FORMED_AT,
            llm: true,
        });

        expect(report.employees).toEqual([]);
        expect(report.parts).toEqual([]);
        expect(report.status).toBe('skipped');
        expect(report.failureReason).toBe('no_calls');
    });

    it('неизвестный отдел — NotFoundError', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({ departmentId: 'nope', formedAt: FORMED_AT, llm: true }),
        ).rejects.toThrow(/nope/);
    });
});
