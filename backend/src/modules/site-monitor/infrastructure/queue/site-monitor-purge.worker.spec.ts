import { testSettings } from '../../application/test-doubles';
import type { Queue } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { GracefulWorkerHost } from '../../../../shared/queue/graceful-worker-host';
import type { PurgeSiteMonitorDataUseCase } from '../../application/purge-site-monitor-data.use-case';
import { SITE_MONITOR_CONFIG } from '../../site-monitor.config';
import { SiteMonitorPurgeWorker } from './site-monitor-purge.worker';

const RESULT = { draftsDeleted: 2, supersededDeleted: 1, runsShotsPurged: 3 };

function setup(execute = vi.fn().mockResolvedValue(RESULT)): {
    worker: SiteMonitorPurgeWorker;
    execute: typeof execute;
    upsertJobScheduler: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
} {
    const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
    const info = vi.fn();
    const error = vi.fn();
    const logger = { info, error, warn: vi.fn(), setContext: () => undefined };
    const worker = new SiteMonitorPurgeWorker(
        { upsertJobScheduler } as unknown as Queue,
        { execute } as unknown as PurgeSiteMonitorDataUseCase,
        testSettings,
        logger as unknown as PinoLogger,
    );
    return { worker, execute, upsertJobScheduler, info, error };
}

describe('SiteMonitorPurgeWorker', () => {
    it('is a GracefulWorkerHost', () => {
        expect(setup().worker).toBeInstanceOf(GracefulWorkerHost);
    });

    it('registers the daily repeatable job scheduler on bootstrap', async () => {
        const { worker, upsertJobScheduler } = setup();

        await worker.onApplicationBootstrap();

        expect(upsertJobScheduler).toHaveBeenCalledWith(
            'site-monitor-purge',
            { pattern: SITE_MONITOR_CONFIG.base.purgeCron, tz: 'Europe/Moscow' },
            { name: 'purge-site-monitor-data', data: {} },
        );
    });

    it('runs the purge with the current time, logs and returns the counts', async () => {
        const { worker, execute, info } = setup();
        const before = Date.now();

        const result = await worker.process();

        expect(result).toEqual(RESULT);
        const [call] = execute.mock.calls as [[{ now: Date }]];
        const now = call[0].now;
        expect(now.getTime()).toBeGreaterThanOrEqual(before);
        expect(now.getTime()).toBeLessThanOrEqual(Date.now());
        expect(info).toHaveBeenCalledWith(
            { draftsDeleted: 2, supersededDeleted: 1, runsShotsPurged: 3 },
            'Site monitor data purged',
        );
    });

    it('rethrows a purge error so the job is marked failed', async () => {
        const { worker } = setup(vi.fn().mockRejectedValue(new Error('db is down')));

        await expect(worker.process()).rejects.toThrow('db is down');
    });

    it('logs a failed job with the error under err', () => {
        const { worker, error } = setup();
        const failure = new Error('db is down');

        worker.onFailed(undefined, failure);

        expect(error).toHaveBeenCalledWith({ err: failure }, 'Site monitor purge failed');
    });
});
