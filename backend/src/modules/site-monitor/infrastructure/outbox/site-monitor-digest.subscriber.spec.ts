import { describe, expect, it, vi } from 'vitest';
import { DomainEvent } from '../../../../shared/ddd';
import type { SendDailyDigestUseCase } from '../../application/send-daily-digest.use-case';
import { SiteMonitorRunPublishedEvent } from '../../contracts/run-published.event';
import {
    SITE_MONITOR_DIGEST_SUBSCRIBER,
    SiteMonitorDigestSubscriber,
    UnexpectedSiteMonitorEventError,
} from './site-monitor-digest.subscriber';

const RUN_ID = '5b0e6c1e-7d1f-4f43-9a3e-2b1c0d9e8f7a';
const metadata = { timestamp: 1_700_000_000_000 };

const published = (firstPublication: boolean): SiteMonitorRunPublishedEvent =>
    new SiteMonitorRunPublishedEvent({
        aggregateId: RUN_ID,
        runId: RUN_ID,
        date: '2026-11-26',
        firstPublication,
        metadata,
    });

function setup(): { execute: ReturnType<typeof vi.fn>; subscriber: SiteMonitorDigestSubscriber } {
    const execute = vi.fn().mockResolvedValue({ outcome: 'sent' });
    const subscriber = new SiteMonitorDigestSubscriber({
        execute,
    } as unknown as SendDailyDigestUseCase);
    return { execute, subscriber };
}

describe('SiteMonitorDigestSubscriber', () => {
    it('has a stable name', () => {
        expect(setup().subscriber.name).toBe(SITE_MONITOR_DIGEST_SUBSCRIBER);
        expect(SITE_MONITOR_DIGEST_SUBSCRIBER).toBe('site-monitor.send-daily-digest');
    });

    it('sends the digest on the first publication of a day', async () => {
        const { execute, subscriber } = setup();
        await subscriber.handle(published(true));
        expect(execute).toHaveBeenCalledWith({ runId: RUN_ID, date: '2026-11-26' });
    });

    it('does nothing on a repeated publication', async () => {
        const { execute, subscriber } = setup();
        await subscriber.handle(published(false));
        expect(execute).not.toHaveBeenCalled();
    });

    it('propagates delivery errors to the outbox', async () => {
        const { execute, subscriber } = setup();
        execute.mockRejectedValue(new Error('retry later'));
        await expect(subscriber.handle(published(true))).rejects.toThrow('retry later');
    });

    it('rejects foreign events', async () => {
        class Other extends DomainEvent {}
        const { subscriber } = setup();
        const foreign = new Other({ aggregateId: 'x', metadata });
        await expect(subscriber.handle(foreign)).rejects.toBeInstanceOf(
            UnexpectedSiteMonitorEventError,
        );
    });
});
