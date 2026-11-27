import { SITE_MONITOR_CONFIG } from '../site-monitor.config';

export interface SiteMonitorIngestLimits {
    /** Лимит JSON-тела `/site-monitor/ingest` в формате Express (`16mb`). */
    ingestJsonLimit: string;
    /** Лимит raw `image/png` для `/site-monitor/ingest`. */
    ingestPngLimit: string;
}

/** Публичный контракт модуля: лимиты тела запроса приёма для `configureHttp`. */
export function siteMonitorIngestLimits(
    profile: Parameters<typeof SITE_MONITOR_CONFIG.forProfile>[0],
): SiteMonitorIngestLimits {
    const settings = SITE_MONITOR_CONFIG.forProfile(profile);
    return {
        ingestJsonLimit: `${String(settings.maxBodyMb)}mb`,
        ingestPngLimit: `${String(settings.maxShotMb)}mb`,
    };
}
