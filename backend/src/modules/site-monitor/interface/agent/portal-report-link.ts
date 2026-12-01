export type PortalReportTab = 'added' | 'removed' | 'reliability';

export interface PortalReportTarget {
    date: string;
    tab?: PortalReportTab;
    card?: string;
}

/** Ссылка на отчёт дня в портале; `null`, если адрес портала не настроен. */
export function portalReportLink(
    portalUrl: string | null,
    target: PortalReportTarget,
): string | null {
    if (portalUrl === null) return null;
    const base = portalUrl.replace(/\/+$/, '');
    let url = `${base}/site-monitor/${encodeURIComponent(target.date)}`;
    if (target.tab !== undefined) url += `?tab=${encodeURIComponent(target.tab)}`;
    else if (target.card !== undefined) url += `?card=${encodeURIComponent(target.card)}`;
    return url;
}
