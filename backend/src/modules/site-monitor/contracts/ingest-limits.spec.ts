import { describe, expect, it } from 'vitest';
import { siteMonitorIngestLimits } from './ingest-limits';

describe('siteMonitorIngestLimits', () => {
    it('returns the Express limits of the ingest body parsers', () => {
        expect(siteMonitorIngestLimits('production')).toEqual({
            ingestJsonLimit: '16mb',
            ingestPngLimit: '5mb',
        });
    });
});
