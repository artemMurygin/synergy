import type { UnlinkedEmployee, UnlinkedReason } from '../analytics/unlinked-employees';
import {
    dayTitle,
    escapeHtml,
    monthTitle,
    percent,
    periodLine,
    shortDate,
    signed,
} from '../quality-report/number-format';
import type { ReportPeriod } from '../quality-report/report-period';
import { TrendMark } from '../quality-report/trend-mark';
import type { EmployeeDayResult } from './employee-day-result';
import type { ReportDay } from './report-day';
import type { ReportDepartment } from './report-department';

/** Что нужно для текста: личный отчёт без `parts` (агрегат подходит как есть). */
export interface PersonalReportView {
    department: ReportDepartment;
    period: ReportPeriod;
    day: ReportDay;
    /** Уже отсортированные сотрудники. */
    employees: readonly EmployeeDayResult[];
    unlinked: readonly UnlinkedEmployee[];
}

export interface PersonalReportFormatSettings {
    /** Целевой показатель качества в процентах. */
    targetPercent: number;
    stableDeltaPercent: number;
    /** Лимит длины одного сообщения Telegram. */
    messageMaxChars: number;
}

const UNLINKED_REASONS: Readonly<Record<UnlinkedReason, string>> = {
    no_email: 'нет email',
    email_not_in_calls: 'нет звонков с этим email',
};

const header = (view: PersonalReportView, targetPercent: number): string[] => {
    const lines = [
        `📊 Качество звонков · ${escapeHtml(view.department.name)} · Vocal AI`,
        `<b>Целевой показатель: ${String(Math.round(targetPercent))}%</b>`,
        '',
    ];
    // Совпадает с ежедневным отчётом: 1-го числа период — прошлый месяц.
    if (view.period.reportDate.endsWith('-01')) {
        lines.push(`Итог за ${monthTitle(view.period.reportMonth)}`);
    }
    lines.push(
        `${periodLine(view.period.from, view.period.to)} · звонки за ${dayTitle(view.day.date)}`,
        '',
    );
    return lines;
};

const employeeBlock = (
    employee: EmployeeDayResult,
    rank: number,
    dayDate: string,
    stableTenths: number,
): string => {
    const delta = employee.deltaTenths;
    const baseline = employee.baseline;
    let score = percent(employee.score.tenths);
    let icon = '';
    if (delta !== null && baseline !== null) {
        const since = baseline.date === dayDate ? '' : ` к ${shortDate(baseline.date)}`;
        score += ` (${signed(delta)}${since})`;
        icon = `${TrendMark.icon(TrendMark.fromDelta(delta, stableTenths))} `;
    }
    const lines = [
        `${icon}${String(rank)}. ${escapeHtml(employee.fullName)} — ${score} · вчера ${String(employee.callsDay)} зв.`,
    ];
    if (employee.mistakes.length === 0) {
        lines.push('   • ошибок нет');
    } else {
        for (const m of employee.mistakes) {
            lines.push(
                `   • ${escapeHtml(m.displayText)} — ${String(m.count)} из ${String(employee.callsDay)}`,
            );
        }
    }
    return lines.join('\n');
};

const unlinkedBlock = (unlinked: readonly UnlinkedEmployee[]): string =>
    `⚠️ Нет в отчёте: ${unlinked
        .map((u) => `${escapeHtml(u.name)} — ${UNLINKED_REASONS[u.reason]}`)
        .join('; ')}`;

/**
 * HTML-части личного отчёта (parse_mode=HTML). Делится по границам сотрудников:
 * шапка в первой части, несвязанные в последней, нумерация сквозная.
 */
export const formatPersonalReport = (
    view: PersonalReportView,
    settings: PersonalReportFormatSettings,
): string[] => {
    const stableTenths = Math.round(settings.stableDeltaPercent * 10);
    const blocks = view.employees.map((e, i) =>
        employeeBlock(e, i + 1, view.day.date, stableTenths),
    );

    const parts: string[] = [];
    let current = `${header(view, settings.targetPercent).join('\n')}\n`;
    let hasBlocks = false;
    const append = (block: string): void => {
        const candidate = hasBlocks ? `${current}\n${block}` : `${current}${block}`;
        if (hasBlocks && candidate.length > settings.messageMaxChars) {
            parts.push(current);
            current = block;
        } else {
            current = candidate;
        }
        hasBlocks = true;
    };
    for (const block of blocks) append(block);

    if (view.unlinked.length > 0) {
        const block = unlinkedBlock(view.unlinked);
        const candidate = `${current}\n\n${block}`;
        if (candidate.length > settings.messageMaxChars) {
            parts.push(current);
            current = block;
        } else {
            current = candidate;
        }
    }
    parts.push(current);
    return parts;
};
