import { describe, expect, it } from 'vitest';
import type { UnlinkedEmployee } from '../../../domain/analytics/unlinked-employees';
import { EmployeeDayResult } from '../../../domain/personal-report/employee-day-result';
import { EmployeeMistake } from '../../../domain/personal-report/employee-mistake';
import {
    formatPersonalReport,
    type PersonalReportView,
} from '../../../domain/personal-report/format-personal-report';
import { ReportDay } from '../../../domain/personal-report/report-day';
import { ReportDepartment } from '../../../domain/personal-report/report-department';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';

const settings = { targetPercent: 90, stableDeltaPercent: 0.5, messageMaxChars: 3900 };

const mistake = (title: string, count: number, text: string | null = null): EmployeeMistake =>
    EmployeeMistake.create({ metricId: title, title, count, text });

const employee = (props: {
    key: string;
    name: string;
    percent: number;
    callsDay: number;
    baseline?: { date: string; percent: number };
    mistakes?: EmployeeMistake[];
}): EmployeeDayResult =>
    EmployeeDayResult.create({
        employeeKey: props.key,
        fullName: props.name,
        score: QualityScore.fromPercent(props.percent),
        callsPeriod: 100,
        callsDay: props.callsDay,
        baseline: props.baseline
            ? { date: props.baseline.date, score: QualityScore.fromPercent(props.baseline.percent) }
            : null,
        mistakes: props.mistakes ?? [],
        phrasing: 'none',
    });

const view = (
    employees: EmployeeDayResult[],
    unlinked: UnlinkedEmployee[] = [],
    formedAt = new Date('2026-12-16T06:00:00Z'),
    departmentName = 'ОП 3 Ярославль',
): PersonalReportView => ({
    department: ReportDepartment.create('d1', departmentName),
    period: ReportPeriod.forFormation(formedAt),
    day: ReportDay.forFormation(formedAt),
    employees: [...employees].sort(
        (a, b) => b.score.tenths - a.score.tenths || a.fullName.localeCompare(b.fullName, 'ru'),
    ),
    unlinked,
});

describe('formatPersonalReport', () => {
    it('сообщение отдела из трёх сотрудников по спеке', () => {
        const parts = formatPersonalReport(
            view(
                [
                    employee({
                        key: 'a@x',
                        name: 'Иванова Анна',
                        percent: 88.4,
                        callsDay: 23,
                        baseline: { date: '2026-12-15', percent: 87.2 },
                        mistakes: [
                            mistake('Бюджет', 9, 'не выясняет бюджет клиента'),
                            mistake('Шаг', 6),
                        ],
                    }),
                    employee({
                        key: 'b@x',
                        name: 'Петров Сергей',
                        percent: 79.4,
                        callsDay: 18,
                        baseline: { date: '2026-12-12', percent: 82.1 },
                        mistakes: [mistake('Приветствие', 2)],
                    }),
                    employee({ key: 'c@x', name: 'Яковлев Олег', percent: 70, callsDay: 4 }),
                ],
                [{ id: 'u1', name: 'Сидоров Павел', reason: 'no_email' }],
            ),
            settings,
        );
        expect(parts).toHaveLength(1);
        expect(parts[0]).toMatchInlineSnapshot(`
          "📊 Качество звонков · ОП 3 Ярославль · Vocal AI
          <b>Целевой показатель: 90%</b>

          Период: 1–16 декабря 2026 · звонки за 15 декабря

          🟢 1. Иванова Анна — 88,4% (+1,2%) · вчера 23 зв.
             • не выясняет бюджет клиента — 9 из 23
             • Шаг — 6 из 23
          🔴 2. Петров Сергей — 79,4% (−2,7% к 12 дек.) · вчера 18 зв.
             • Приветствие — 2 из 18
          3. Яковлев Олег — 70,0% · вчера 4 зв.
             • ошибок нет

          ⚠️ Нет в отчёте: Сидоров Павел — нет email"
        `);
    });

    it('1-го числа: строка «Итог за месяц»', () => {
        const [text] = formatPersonalReport(
            view(
                [employee({ key: 'a@x', name: 'А', percent: 80, callsDay: 1 })],
                [],
                new Date('2027-01-01T06:00:00Z'),
            ),
            settings,
        );
        expect(text).toContain('Итог за декабрь 2026');
        expect(text).toContain('Период: 1–31 декабря 2026 · звонки за 31 декабря');
    });

    it('значки: ⚪ для малого изменения, ноль без знака', () => {
        const [text] = formatPersonalReport(
            view([
                employee({
                    key: 'a@x',
                    name: 'А',
                    percent: 80,
                    callsDay: 2,
                    baseline: { date: '2026-12-15', percent: 80 },
                }),
            ]),
            settings,
        );
        expect(text).toContain('⚪ 1. А — 80,0% (0,0%)');
    });

    it('экранирует ФИО, отдел, ошибки и несвязанных', () => {
        const [text] = formatPersonalReport(
            view(
                [
                    employee({
                        key: 'a@x',
                        name: 'Иван <b>&',
                        percent: 80,
                        callsDay: 2,
                        mistakes: [mistake('К', 1, 'текст <i>&')],
                    }),
                ],
                [{ id: 'u', name: 'Петр <x>', reason: 'email_not_in_calls' }],
                undefined,
                'ОП <1>',
            ),
            settings,
        );
        expect(text).toContain('ОП &lt;1&gt;');
        expect(text).toContain('Иван &lt;b&gt;&amp;');
        expect(text).toContain('текст &lt;i&gt;&amp;');
        expect(text).toContain('Петр &lt;x&gt; — нет звонков с этим email');
        expect(text).not.toContain('<i>');
    });

    it('делит 20 сотрудников на части по границам сотрудников', () => {
        const employees = Array.from({ length: 20 }, (_, i) =>
            employee({
                key: `e${String(i)}@x`,
                name: `Сотрудник ${String(100 + i)}`,
                percent: 95 - i,
                callsDay: 10,
                mistakes: [mistake('К', 3, 'x'.repeat(100))],
            }),
        );
        const parts = formatPersonalReport(
            view(employees, [{ id: 'u', name: 'Нет Email', reason: 'no_email' }]),
            { ...settings, messageMaxChars: 1000 },
        );
        expect(parts.length).toBeGreaterThan(1);
        for (const p of parts) expect(p.length).toBeLessThanOrEqual(1000);
        expect(parts[0]).toContain('📊 Качество звонков');
        expect(parts.slice(1).every((p) => !p.includes('📊'))).toBe(true);
        expect(parts.at(-1)).toContain('⚠️ Нет в отчёте');
        expect(parts.slice(0, -1).every((p) => !p.includes('⚠️'))).toBe(true);
        const joined = parts.join('\n');
        for (let i = 1; i <= 20; i++)
            expect(joined).toMatch(new RegExp(`${String(i)}\\. Сотрудник`));
        // каждый сотрудник целиком в одной части: его строка и ошибка рядом
        for (const p of parts) {
            const rows = (p.match(/\. Сотрудник/g) ?? []).length;
            const bullets = (p.match(/• /g) ?? []).length;
            expect(bullets).toBe(rows);
        }
    });
});
