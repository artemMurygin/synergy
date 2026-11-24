import { defineModuleConfig } from '../../shared/config/define-module-config';

/**
 * Настройки модуля files. S3 (`S3_*`) и `FILES_DOWNLOAD_TOKEN_SECRET` остаются в env.
 * Профильных различий нет.
 */
export const FILES_CONFIG = defineModuleConfig({
    base: {
        maxRecordingMb: 1024,
        maxDocumentMb: 50,
        maxImageMb: 20,
        documentRetentionDays: 30,
        recordingRetentionDays: 1,
        maxHoldDays: 7,
        purgeCron: '0 3 * * *',
        downloadLinkTtlSec: 300,
    },
    development: {},
    production: {},
});
