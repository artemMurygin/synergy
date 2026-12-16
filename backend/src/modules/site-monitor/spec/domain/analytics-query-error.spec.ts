import { describe, expect, it } from 'vitest';
import { AnalyticsQueryError, SiteMonitorErrorCode } from '../../domain/errors';

describe('AnalyticsQueryError', () => {
    it.each(['rejected', 'timeout', 'invalid'] as const)(
        'хранит код %s и текст для агента',
        (reason) => {
            const error = new AnalyticsQueryError(reason, 'недоступный объект: users');
            expect(error.reason).toBe(reason);
            expect(error.message).toBe('недоступный объект: users');
            expect(error.code).toBe(SiteMonitorErrorCode.AnalyticsQuery);
            expect(error).toBeInstanceOf(Error);
        },
    );
});
