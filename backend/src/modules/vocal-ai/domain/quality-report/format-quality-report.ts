import type { ReportComparison } from './compare-with-baseline';
import type { DailyQualityReport } from './daily-quality-report';
import { TrendMark } from './trend-mark';

export interface FormatQualityReportInput {
    report: DailyQualityReport;
    comparison: ReportComparison;
    belowThresholdPercent: number;
    stableDeltaPercent: number;
}

const MINUS = '−';
const MONTHS = [
    'январь',
    'февраль',
    'март',
    'апрель',
    'май',
    'июнь',
    'июль',
    'август',
    'сентябрь',
    'октябрь',
    'ноябрь',
    'декабрь',
];

const numberFormat = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
});

const escapeHtml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const percent = (tenths: number): string => `${numberFormat.format(Math.abs(tenths) / 10)}%`;

/** Изменение со знаком: «+» / «−» (U+2212), ноль без знака. */
const signed = (deltaTenths: number): string => {
    if (deltaTenths > 0) return `+${percent(deltaTenths)}`;
    if (deltaTenths < 0) return `${MINUS}${percent(deltaTenths)}`;
    return percent(0);
};

const withDelta = (score: number, delta: number | null): string =>
    delta === null ? percent(score) : `${percent(score)} (${signed(delta)})`;

const monthTitle = (reportMonth: string): string => {
    const [year, month] = reportMonth.split('-');
    return `${MONTHS[Number(month) - 1]} ${year}`;
};

/** HTML-сообщение отчёта (parse_mode=HTML). */
export const formatQualityReport = ({
    report,
    comparison,
    belowThresholdPercent,
    stableDeltaPercent,
}: FormatQualityReportInput): string => {
    const stableTenths = Math.round(stableDeltaPercent * 10);
    const thresholdTenths = Math.round(belowThresholdPercent * 10);
    const rows = report.departments.map((d, i) => ({
        label: escapeHtml(d.department.label),
        tenths: d.score.tenths,
        delta: comparison.deltaByKey.get(d.department.key) ?? null,
        rank: i + 1,
    }));

    const lines: string[] = ['📊 Оценка качества звонков · Vocal AI'];
    if (report.period.reportDate.endsWith('-01')) {
        lines.push(`Итог за ${monthTitle(report.period.reportMonth)}`);
    }
    lines.push(
        `Общая оценка по компании: ${withDelta(report.company.tenths, comparison.companyDelta)}`,
        '',
        'Рейтинг отделов продаж',
        '',
    );
    for (const r of rows) {
        const icon =
            r.delta === null
                ? ''
                : `${TrendMark.icon(TrendMark.fromDelta(r.delta, stableTenths))} `;
        lines.push(`${icon}${String(r.rank)}. ${r.label} — ${withDelta(r.tenths, r.delta)}`);
    }

    const summary: string[] = [];
    let best: { label: string; delta: number } | null = null;
    let worst: { label: string; delta: number } | null = null;
    for (const r of rows) {
        if (r.delta === null) continue;
        if (r.delta > 0 && (best === null || r.delta > best.delta))
            best = { label: r.label, delta: r.delta };
        if (r.delta < 0 && (worst === null || r.delta < worst.delta))
            worst = { label: r.label, delta: r.delta };
    }
    if (best) summary.push(`📈 Лучший рост: ${best.label} (${signed(best.delta)})`);
    if (worst) summary.push(`📉 Сильнейшее падение: ${worst.label} (${signed(worst.delta)})`);
    const below = rows.filter((r) => r.tenths < thresholdTenths);
    if (below.length > 0) {
        const list = below.map((r) => `${r.label} (${percent(r.tenths)})`).join(', ');
        summary.push(
            `⚠️ Ниже порога ${numberFormat.format(belowThresholdPercent).replace(/,0$/, '')}%: ${list}`,
        );
    }
    if (summary.length > 0) lines.push('', ...summary);

    return lines.join('\n');
};
