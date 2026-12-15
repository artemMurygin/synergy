import { RenderTimeoutError } from '../../domain/ports/document-renderer.port';

interface Waiter {
    grant: () => void;
}

/** Семафор процесса: не больше `maxConcurrent` одновременных рендеров, ожидание ограничено дедлайном. */
export class RenderSemaphore {
    private active = 0;
    private readonly queue: Waiter[] = [];

    constructor(private readonly maxConcurrent: number) {}

    /** Слот или ожидание в порядке очереди; по `deadlineAt` (мс epoch) — `RenderTimeoutError`. */
    acquire(deadlineAt: number): Promise<() => void> {
        if (this.active < this.maxConcurrent && this.queue.length === 0) {
            this.active += 1;
            return Promise.resolve(this.releaser());
        }
        const remaining = deadlineAt - Date.now();
        if (remaining <= 0) {
            return Promise.reject(new RenderTimeoutError('Рендер не дождался свободного слота'));
        }
        return new Promise<() => void>((resolve, reject) => {
            const waiter: Waiter = {
                grant: () => {
                    clearTimeout(timer);
                    this.active += 1;
                    resolve(this.releaser());
                },
            };
            const timer = setTimeout(() => {
                const index = this.queue.indexOf(waiter);
                if (index >= 0) this.queue.splice(index, 1);
                reject(new RenderTimeoutError('Рендер не дождался свободного слота'));
            }, remaining);
            this.queue.push(waiter);
        });
    }

    private releaser(): () => void {
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.active -= 1;
            this.queue.shift()?.grant();
        };
    }
}
