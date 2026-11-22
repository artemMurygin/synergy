import { describe, expect, it, vi } from 'vitest';
import { Worker } from 'bullmq';
import { GracefulWorkerHost, WORKER_SHUTDOWN_REASON } from './graceful-worker-host';

class TestWorkerHost extends GracefulWorkerHost {
    process(): Promise<void> {
        return Promise.resolve();
    }
}

function attachWorker(host: TestWorkerHost): {
    cancelAllJobs: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
} {
    const cancelAllJobs = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    const worker = { cancelAllJobs, close };
    Object.setPrototypeOf(worker, Worker.prototype);
    Reflect.set(host, '_worker', worker);
    return { cancelAllJobs, close };
}

describe('GracefulWorkerHost', () => {
    it('cancels active jobs and closes the worker before application shutdown', async () => {
        const host = new TestWorkerHost();
        const { cancelAllJobs, close } = attachWorker(host);

        await host.beforeApplicationShutdown();

        expect(cancelAllJobs).toHaveBeenCalledWith(WORKER_SHUTDOWN_REASON);
        expect(close).toHaveBeenCalledOnce();
        expect(cancelAllJobs.mock.invocationCallOrder[0]).toBeLessThan(
            close.mock.invocationCallOrder[0],
        );
    });

    it('does nothing when the worker was never registered', async () => {
        const host = new TestWorkerHost();

        await expect(host.beforeApplicationShutdown()).resolves.toBeUndefined();
    });
});
