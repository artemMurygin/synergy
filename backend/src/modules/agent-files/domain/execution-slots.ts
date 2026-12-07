import { ExecutionBusyError } from './errors';

export type Release = () => void;

interface Waiter {
    grant: (release: Release) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

/** Общий семафор скриптов и конвертаций: не больше `maxConcurrent` одновременно, очередь FIFO. */
export class ExecutionSlots {
    private active = 0;
    private readonly queue: Waiter[] = [];

    constructor(private readonly maxConcurrent: number) {}

    acquire(waitMs: number): Promise<Release> {
        if (this.active < this.maxConcurrent) {
            this.active += 1;
            return Promise.resolve(this.makeRelease());
        }
        if (waitMs <= 0) return Promise.reject(new ExecutionBusyError());
        return new Promise<Release>((resolve, reject) => {
            const waiter: Waiter = {
                grant: resolve,
                reject,
                timer: setTimeout(() => {
                    const index = this.queue.indexOf(waiter);
                    if (index >= 0) this.queue.splice(index, 1);
                    reject(new ExecutionBusyError());
                }, waitMs),
            };
            this.queue.push(waiter);
        });
    }

    private makeRelease(): Release {
        let released = false;
        return () => {
            if (released) return;
            released = true;
            const next = this.queue.shift();
            if (next === undefined) {
                this.active -= 1;
                return;
            }
            clearTimeout(next.timer);
            next.grant(this.makeRelease());
        };
    }
}
