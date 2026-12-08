import type { ReportComparison } from './compare-with-baseline';
import type { DailyQualityReport } from './daily-quality-report';
import { TrendMark } from './trend-mark';

export interface FormatQualityReportInput {
    report: DailyQualityReport;
    comparison: ReportComparison;
    /** Целевой показатель качества в процентах (строка в шапке сообщения). */
    targetPercent: number;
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

const MONTHS_GENITIVE = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
];

/** Europe/Moscow — UTC+3 без перехода на летнее время, как в `ReportPeriod`. */
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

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

const toMsk = (moment: Date): Date => new Date(moment.getTime() + MSK_OFFSET_MS);

/** «Период: 1–8 декабря 2026»: границы данных по МСК, `to` не включается. Период всегда в пределах одного месяца. */
const periodLine = (from: Date, to: Date): string => {
    const first = toMsk(from);
    const last = toMsk(new Date(to.getTime() - 1));
    const month = MONTHS_GENITIVE[first.getUTCMonth()];
    return `Период: ${String(first.getUTCDate())}–${String(last.getUTCDate())} ${month} ${String(first.getUTCFullYear())}`;
};

const pickExtremes = (
    rows: readonly { label: string; delta: number | null }[],
): {
    best: { label: string; delta: number } | null;
    worst: { label: string; delta: number } | null;
} => {
    let best: { label: string; delta: number } | null = null;
    let worst: { label: string; delta: number } | null = null;
    for (const r of rows) {
        if (r.delta === null) continue;
        if (r.delta > 0 && (best === null || r.delta > best.delta))
            best = { label: r.label, delta: r.delta };
        if (r.delta < 0 && (worst === null || r.delta < worst.delta))
            worst = { label: r.label, delta: r.delta };
    }
    return { best, worst };
};

/** HTML-сообщение отчёта (parse_mode=HTML): итоговые показатели сверху, затем рейтинг. */
export const formatQualityReport = ({
    report,
    comparison,
    targetPercent,
    stableDeltaPercent,
}: FormatQualityReportInput): string => {
    const stableTenths = Math.round(stableDeltaPercent * 10);
    const rows = report.departments.map((d, i) => ({
        label: escapeHtml(d.department.label),
        tenths: d.score.tenths,
        delta: comparison.deltaByKey.get(d.department.key) ?? null,
        rank: i + 1,
    }));

    const lines: string[] = [
        '📊 Оценка качества звонков · Vocal AI',
        `<b>Целевой показатель: ${String(Math.round(targetPercent))}%</b>`,
        '',
    ];
    if (report.period.reportDate.endsWith('-01')) {
        lines.push(`Итог за ${monthTitle(report.period.reportMonth)}`);
    }
    lines.push(
        periodLine(report.period.from, report.period.to),
        `Общая оценка по компании: ${withDelta(report.company.tenths, comparison.companyDelta)}`,
    );
    const { best, worst } = pickExtremes(rows);
    if (best) lines.push(`📈 Лучший рост: ${best.label} (${signed(best.delta)})`);
    if (worst) lines.push(`📉 Сильнейшее падение: ${worst.label} (${signed(worst.delta)})`);

    lines.push('', 'Рейтинг отделов продаж', '');
    for (const r of rows) {
        const icon =
            r.delta === null
                ? ''
                : `${TrendMark.icon(TrendMark.fromDelta(r.delta, stableTenths))} `;
        lines.push(`${icon}${String(r.rank)}. ${r.label} — ${withDelta(r.tenths, r.delta)}`);
    }

    return lines.join('\n');
};
