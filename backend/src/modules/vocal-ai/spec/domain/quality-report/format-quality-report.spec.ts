import { describe, expect, it } from 'vitest';
import { compareWithBaseline } from '../../../domain/quality-report/compare-with-baseline';
import { DailyQualityReport } from '../../../domain/quality-report/daily-quality-report';
import { DepartmentScore } from '../../../domain/quality-report/department-score';
import { formatQualityReport } from '../../../domain/quality-report/format-quality-report';
import { QualityScore } from '../../../domain/quality-report/quality-score';
import { ReportPeriod } from '../../../domain/quality-report/report-period';
import { SalesDepartment } from '../../../domain/quality-report/sales-department';

const fieldDept = (raw: string): SalesDepartment => {
    const d = SalesDepartment.fromFieldValue(raw);
    if (!d) throw new Error('empty department');
    return d;
};

const MID_MONTH = new Date('2026-12-07T06:00:00Z');

const build = (
    company: number,
    deps: [string, number][],
    formedAt: Date = MID_MONTH,
): DailyQualityReport =>
    DailyQualityReport.create({
        period: ReportPeriod.forFormation(formedAt),
        projectId: '515',
        company: QualityScore.fromPercent(company),
        companyCalls: 100,
        departments: deps.map(([k, p]) =>
            DepartmentScore.create(fieldDept(k), QualityScore.fromPercent(p), 5),
        ),
    });

const format = (report: DailyQualityReport, baseline: DailyQualityReport | null): string =>
    formatQualityReport({
        report,
        comparison: compareWithBaseline(report, baseline),
        targetPercent: 90,
        stableDeltaPercent: 0.5,
    });

describe('formatQualityReport', () => {
    it('полное сообщение по спеке', () => {
        const current = build(76.3, [
            ['10', 82.2],
            ['1', 78.5],
            ['12', 68.4],
        ]);
        const baseline = build(74.9, [
            ['10', 78.1],
            ['1', 78.1],
            ['12', 73.1],
        ]);
        expect(format(current, baseline)).toBe(
            [
                '📊 Оценка качества звонков · Vocal AI',
                '<b>Целевой показатель: 90%</b>',
                '',
                'Период: 1–7 декабря 2026',
                'Общая оценка по компании: 76,3% (+1,4%)',
                '📈 Лучший рост: 10 (+4,1%)',
                '📉 Сильнейшее падение: 12 (−4,7%)',
                '',
                'Рейтинг отделов продаж',
                '',
                '🟢 1. 10 — 82,2% (+4,1%)',
                '⚪ 2. 1 — 78,5% (+0,4%)',
                '🔴 3. 12 — 68,4% (−4,7%)',
            ].join('\n'),
        );
    });

    it('нулевое изменение без знака, значок ⚪, строк роста и падения нет', () => {
        const current = build(70, [['10', 80]]);
        const baseline = build(70, [['10', 80]]);
        const text = format(current, baseline);
        expect(text).toContain('Общая оценка по компании: 70,0% (0,0%)');
        expect(text).toContain('⚪ 1. 10 — 80,0% (0,0%)');
        expect(text).not.toContain('Лучший рост');
        expect(text).not.toContain('Сильнейшее падение');
    });

    it('строка роста только при положительных, падения только при отрицательных', () => {
        const current = build(70, [
            ['10', 82],
            ['11', 75],
        ]);
        const baseline = build(70, [
            ['10', 80],
            ['11', 75],
        ]);
        const text = format(current, baseline);
        expect(text).toContain('📈 Лучший рост: 10 (+2,0%)');
        expect(text).not.toContain('Сильнейшее падение');
    });

    it('при равенстве изменений берётся первый по рейтингу', () => {
        const current = build(70, [
            ['10', 90],
            ['11', 85],
        ]);
        const baseline = build(70, [
            ['10', 88],
            ['11', 83],
        ]);
        expect(format(current, baseline)).toContain('📈 Лучший рост: 10 (+2,0%)');
    });

    it('перечня отделов ниже целевого показателя нет, даже если ниже все', () => {
        const low = build(65, [
            ['10', 69.9],
            ['11', 60],
        ]);
        const text = format(low, null);
        expect(text).not.toContain('Ниже');
        expect(text).not.toContain('⚠️');
        expect(text.split('\n').filter((line) => line.includes('69,9%'))).toHaveLength(1);
    });

    it('целевой показатель из настройки, целое без дробной части', () => {
        const text = formatQualityReport({
            report: build(70, [['10', 80]]),
            comparison: compareWithBaseline(build(70, [['10', 80]]), null),
            targetPercent: 85,
            stableDeltaPercent: 0.5,
        });
        expect(text.split('\n')[1]).toBe('<b>Целевой показатель: 85%</b>');
    });

    it('без базы: без скобок, значков и строк роста и падения', () => {
        const text = format(
            build(76.3, [
                ['10', 82.2],
                ['12', 68.4],
            ]),
            null,
        );
        expect(text).toBe(
            [
                '📊 Оценка качества звонков · Vocal AI',
                '<b>Целевой показатель: 90%</b>',
                '',
                'Период: 1–7 декабря 2026',
                'Общая оценка по компании: 76,3%',
                '',
                'Рейтинг отделов продаж',
                '',
                '1. 10 — 82,2%',
                '2. 12 — 68,4%',
            ].join('\n'),
        );
    });

    it('отдел без базы выводится без изменения и значка, остальные со значком', () => {
        const current = build(70, [
            ['10', 80],
            ['13', 75],
        ]);
        const baseline = build(70, [['10', 79]]);
        const text = format(current, baseline);
        expect(text).toContain('🟢 1. 10 — 80,0% (+1,0%)');
        expect(text.split('\n')).toContain('2. 13 — 75,0%');
        expect(text).not.toContain('13 — 75,0% (');
    });

    it('отчёт 1-го числа: строка «Итог за декабрь 2026» после целевого показателя', () => {
        const text = format(build(70, [['10', 80]], new Date('2027-01-01T06:00:00Z')), null);
        expect(text.split('\n').slice(0, 6)).toEqual([
            '📊 Оценка качества звонков · Vocal AI',
            '<b>Целевой показатель: 90%</b>',
            '',
            'Итог за декабрь 2026',
            'Период: 1–31 декабря 2026',
            'Общая оценка по компании: 70,0%',
        ]);
        expect(format(build(70, [['10', 80]], new Date('2026-12-01T06:00:00Z')), null)).toContain(
            'Итог за ноябрь 2026',
        );
    });

    it('период: с 1-го числа по день формирования по МСК; 1-го числа — весь прошлый месяц', () => {
        expect(format(build(70, [['10', 80]], new Date('2026-12-02T06:00:00Z')), null)).toContain(
            'Период: 1–2 декабря 2026',
        );
        expect(format(build(70, [['10', 80]], new Date('2026-12-08T22:30:00Z')), null)).toContain(
            'Период: 1–9 декабря 2026',
        );
        expect(format(build(70, [['10', 80]], new Date('2026-03-01T06:00:00Z')), null)).toContain(
            'Период: 1–28 февраля 2026',
        );
    });

    it('в отчёте не 1-го числа строки «Итог за» нет', () => {
        expect(format(build(70, [['10', 80]]), null)).not.toContain('Итог за');
    });

    it('экранирует &, <, > в названиях', () => {
        const text = format(build(60, [['A&B <x>', 60]]), null);
        expect(text).toContain('1. A&amp;B &lt;x&gt; — 60,0%');
        expect(text).not.toContain('<x>');
    });

    describe('эталон: 34 отдела', () => {
        const cities = ['ЯР', 'ВР', 'УЛ'];
        const deps = (shift: number): [string, number][] =>
            Array.from({ length: 34 }, (_, i): [string, number] => {
                const key =
                    i < 30 ? `${String(i + 1)} ${cities[i % 3]}` : `Прочее ${String(i - 29)}`;
                const base = 60 + ((i * 37) % 300) / 10;
                return [key, Math.round((base + (i % 5 === 0 ? -shift : shift)) * 10) / 10];
            });

        it('совпадает со снимком и укладывается в лимит Telegram', () => {
            const current = build(76.3, deps(1.3));
            const baseline = build(74.9, deps(0));
            const text = format(current, baseline);
            expect(text.length).toBeLessThan(4096);
            expect(text).toMatchSnapshot();
        });
    });
});
