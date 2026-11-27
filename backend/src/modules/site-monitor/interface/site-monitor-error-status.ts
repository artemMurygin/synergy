import { HttpStatus } from '@nestjs/common';
import { registerErrorStatuses } from '../../../shared/http/error-status.registry';
import { SiteMonitorAccessErrorCode } from '../application/errors';
import { SiteMonitorErrorCode } from '../domain/errors';

export function registerSiteMonitorErrorStatuses(): void {
    registerErrorStatuses({
        [SiteMonitorErrorCode.InvalidReport]: HttpStatus.BAD_REQUEST,
        [SiteMonitorErrorCode.InvalidShotImage]: HttpStatus.BAD_REQUEST,
        [SiteMonitorErrorCode.RunNotFound]: HttpStatus.NOT_FOUND,
        [SiteMonitorErrorCode.ShotNotExpected]: HttpStatus.NOT_FOUND,
        [SiteMonitorErrorCode.CardNotFound]: HttpStatus.NOT_FOUND,
        [SiteMonitorErrorCode.ShotNotFound]: HttpStatus.NOT_FOUND,
        [SiteMonitorErrorCode.RunNotUploading]: HttpStatus.CONFLICT,
        [SiteMonitorErrorCode.InvalidRunTransition]: HttpStatus.CONFLICT,
        [SiteMonitorAccessErrorCode.AccessDenied]: HttpStatus.FORBIDDEN,
        [SiteMonitorErrorCode.IngestDisabled]: HttpStatus.SERVICE_UNAVAILABLE,
    });
}
