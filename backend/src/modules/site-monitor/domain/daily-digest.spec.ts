import { describe, expect, it } from 'vitest';
import { DailyDigest, InvalidDigestTransitionError } from './daily-digest';
import { ReportDate } from './report-date';

const NOW = new Date('2026-11-26T08:00:00Z');
const date = ReportDate.parse('2026-11-26');

function pending(): DailyDigest {
    return DailyDigest.createPending(date, 'run-1');
}

describe('DailyDigest', () => {
    it('starts pending', () => {
        const digest = pending();
        expect(digest.status).toBe('pending');
        expect(digest.runId).toBe('run-1');
        expect(digest.reservedAt).toBeNull();
    });

    it('pending -> sending -> sent', () => {
        const digest = pending();
        digest.reserve(NOW, new Date(NOW.getTime() - 120_000));
        expect(digest.status).toBe('sending');
        expect(digest.reservedAt).toEqual(NOW);
        digest.markSent(new Date(NOW.getTime() + 1000), 555n);
        expect(digest.status).toBe('sent');
        expect(digest.telegramMessageId).toBe(555n);
        expect(digest.sentAt).toEqual(new Date(NOW.getTime() + 1000));
    });

    it('sending -> pending on a temporary failure', () => {
        const digest = pending();
        digest.reserve(NOW, NOW);
        digest.releaseForRetry();
        expect(digest.status).toBe('pending');
        expect(digest.reservedAt).toBeNull();
    });

    it('sending -> failed with a reason', () => {
        const digest = pending();
        digest.reserve(NOW, NOW);
        digest.fail('bot kicked');
        expect(digest.status).toBe('failed');
        expect(digest.failureReason).toBe('bot kicked');
    });

    it('pending -> skipped with not_configured', () => {
        const digest = pending();
        digest.skip('not_configured');
        expect(digest.status).toBe('skipped');
        expect(digest.failureReason).toBe('not_configured');
    });

    it('sending -> failed with sent mark via markSentUnrecorded; not from sent or pending', () => {
        const digest = pending();
        digest.reserve(NOW, new Date(NOW.getTime() - 120_000));
        const copy = digest.clone();
        digest.markSent(NOW, 9n);
        expect(() => {
            digest.markSentUnrecorded(NOW, 9n);
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            pending().markSentUnrecorded(NOW, 9n);
        }).toThrow(InvalidDigestTransitionError);
        copy.markSentUnrecorded(NOW, 9n);
        expect(copy.status).toBe('failed');
        expect(copy.telegramMessageId).toBe(9n);
        expect(copy.failureReason).toBe('sent_not_recorded: messageId=9');
    });

    it('does not send, fail or skip from the wrong state', () => {
        expect(() => {
            pending().markSent(NOW, 1n);
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            pending().fail('x');
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            pending().releaseForRetry();
        }).toThrow(InvalidDigestTransitionError);
        const sending = pending();
        sending.reserve(NOW, NOW);
        expect(() => {
            sending.skip('not_configured');
        }).toThrow(InvalidDigestTransitionError);
    });

    it.each(['sent', 'failed', 'skipped'] as const)('%s is terminal', (terminal) => {
        const digest = pending();
        if (terminal === 'skipped') {
            digest.skip('not_configured');
        } else {
            digest.reserve(NOW, NOW);
            if (terminal === 'sent') digest.markSent(NOW, 1n);
            else digest.fail('x');
        }
        expect(() => {
            digest.reserve(NOW, new Date(NOW.getTime() + 1e9));
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            digest.markSent(NOW, 2n);
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            digest.fail('y');
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            digest.skip('not_configured');
        }).toThrow(InvalidDigestTransitionError);
        expect(() => {
            digest.releaseForRetry();
        }).toThrow(InvalidDigestTransitionError);
        expect(digest.status).toBe(terminal);
    });

    it('a fresh reservation cannot be taken again, a stale one can', () => {
        const digest = pending();
        digest.reserve(NOW, new Date(NOW.getTime() - 120_000));
        const later = new Date(NOW.getTime() + 60_000);
        expect(digest.isReservationStale(new Date(NOW.getTime() - 60_000))).toBe(false);
        expect(() => {
            digest.reserve(later, new Date(later.getTime() - 120_000));
        }).toThrow(InvalidDigestTransitionError);
        const muchLater = new Date(NOW.getTime() + 180_000);
        expect(digest.isReservationStale(new Date(muchLater.getTime() - 120_000))).toBe(true);
        digest.reserve(muchLater, new Date(muchLater.getTime() - 120_000));
        expect(digest.status).toBe('sending');
        expect(digest.reservedAt).toEqual(muchLater);
    });
});
