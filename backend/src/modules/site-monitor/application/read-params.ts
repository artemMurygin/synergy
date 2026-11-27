import { ArgumentInvalidError } from '../../../shared/errors';
import { RunNotFoundError } from '../domain/errors';
import { ReportDate } from '../domain/report-date';
import type { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type { PublishedRunView } from './views/site-monitor-report.views';

export const SEARCH_MIN = 2;
export const SEARCH_MAX = 200;
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;

/** `YYYY-MM-DD` или `latest`; иное — ArgumentInvalidError. */
export function parseDateRef(raw: string): string {
    if (raw === 'latest') return raw;
    return ReportDate.parse(raw).value;
}

export function checkSearch(q: string | undefined): string | undefined {
    if (q === undefined) return undefined;
    if (q.length < SEARCH_MIN || q.length > SEARCH_MAX) {
        throw new ArgumentInvalidError(
            `q must be ${String(SEARCH_MIN)}..${String(SEARCH_MAX)} characters`,
        );
    }
    return q;
}

export function checkInt(name: string, value: number, min: number, max: number): number {
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new ArgumentInvalidError(`${name} must be an integer ${String(min)}..${String(max)}`);
    }
    return value;
}

/** Опубликованный прогон дня; нет — RunNotFoundError. */
export async function requirePublishedRun(
    query: SiteMonitorReportQueryPort,
    date: string,
): Promise<PublishedRunView> {
    const run = await query.findPublishedRun(parseDateRef(date));
    if (run === null) throw new RunNotFoundError(date);
    return run;
}
