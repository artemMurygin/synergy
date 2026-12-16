export const QUEUE_NAMES = {
    VOCAL_AI_SYNC: 'vocal-ai-sync',
    VOCAL_AI_CALL_DETAIL: 'vocal-ai-call-detail',
    VOCAL_AI_REFERENCE: 'vocal-ai-reference',
    VOCAL_AI_QUALITY_REPORT: 'vocal-ai-quality-report',
    VOCAL_AI_PERSONAL_REPORT: 'vocal-ai-personal-report',
} as const;

export const JOB_NAMES = {
    SYNC_PROJECT_CALLS: 'sync-project-calls',
    FETCH_CALL_DETAIL: 'fetch-call-detail',
    SYNC_REFERENCE_DATA: 'sync-reference-data',
    SEND_QUALITY_REPORT: 'send-quality-report',
    SEND_PERSONAL_REPORTS: 'send-personal-reports',
} as const;
