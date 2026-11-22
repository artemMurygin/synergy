import { WorkerHost } from '@nestjs/bullmq';
import type { BeforeApplicationShutdown } from '@nestjs/common';
import { Worker } from 'bullmq';

export const WORKER_SHUTDOWN_REASON = 'application shutdown';

// Nest closes BullMQ workers and the Postgres pool in the same onApplicationShutdown phase with no
// guaranteed order, so an active job could hit a closed pool. Closing the worker one phase earlier
// lets active jobs finish (or stop on the abort signal) while the pool is still open.
export abstract class GracefulWorkerHost extends WorkerHost implements BeforeApplicationShutdown {
    async beforeApplicationShutdown(): Promise<void> {
        const worker: unknown = Reflect.get(this, '_worker');
        if (!(worker instanceof Worker)) {
            return;
        }
        worker.cancelAllJobs(WORKER_SHUTDOWN_REASON);
        await worker.close();
    }
}
