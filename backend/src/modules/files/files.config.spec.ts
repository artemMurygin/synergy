import { describe, expect, it } from 'vitest';
import { FILES_CONFIG } from './files.config';

describe('FILES_CONFIG', () => {
    it.each(['development', 'production'] as const)('keeps current values in %s', (profile) => {
        expect(FILES_CONFIG.forProfile(profile)).toEqual({
            maxRecordingMb: 1024,
            maxDocumentMb: 50,
            maxImageMb: 20,
            documentRetentionDays: 30,
            recordingRetentionDays: 1,
            maxHoldDays: 7,
            purgeCron: '0 3 * * *',
            downloadLinkTtlSec: 300,
        });
    });
});
