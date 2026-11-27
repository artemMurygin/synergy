import { BaseError } from '../../../shared/errors';

export const SiteMonitorAccessErrorCode = {
    AccessDenied: 'SITE_MONITOR_ACCESS_DENIED',
} as const;

/** У пользователя нет права `site_monitor.read`. */
export class SiteMonitorAccessDeniedError extends BaseError {
    readonly code = SiteMonitorAccessErrorCode.AccessDenied;

    constructor() {
        super('Site monitor reports are not available for this user');
    }
}
