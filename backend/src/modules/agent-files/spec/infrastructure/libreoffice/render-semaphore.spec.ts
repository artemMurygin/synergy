import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RenderTimeoutError } from '../../../domain/ports/document-renderer.port';
import { RenderSemaphore } from '../../../infrastructure/libreoffice/render-semaphore';

describe('RenderSemaphore', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const far = (): number => Date.now() + 60_000;

    it('выдаёт слоты до maxConcurrent сразу', async () => {
        const sem = new RenderSemaphore(2);
        await sem.acquire(far());
        await sem.acquire(far());
        let third = false;
        void sem.acquire(far()).then(() => {
            third = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(third).toBe(false);
    });

    it('освобождение отдаёт слот ожидающим в порядке очереди', async () => {
        const sem = new RenderSemaphore(1);
        const release = await sem.acquire(far());
        const order: number[] = [];
        const second = sem.acquire(far()).then((r) => {
            order.push(2);
            return r;
        });
        const third = sem.acquire(far()).then((r) => {
            order.push(3);
            return r;
        });
        release();
        const r2 = await second;
        expect(order).toEqual([2]);
        r2();
        await third;
        expect(order).toEqual([2, 3]);
    });

    it('по дедлайну бросает RenderTimeoutError и убирает ожидающего из очереди', async () => {
        const sem = new RenderSemaphore(1);
        const release = await sem.acquire(far());
        const waiting = sem.acquire(Date.now() + 1_000);
        const caught = waiting.catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await caught).toBeInstanceOf(RenderTimeoutError);

        // слот не потерян ушедшим ожидающим
        let got = false;
        void sem.acquire(far()).then(() => {
            got = true;
        });
        release();
        await vi.advanceTimersByTimeAsync(0);
        expect(got).toBe(true);
    });

    it('уже истёкший дедлайн сразу даёт ошибку', async () => {
        const sem = new RenderSemaphore(1);
        await sem.acquire(far());
        await expect(sem.acquire(Date.now() - 1)).rejects.toBeInstanceOf(RenderTimeoutError);
    });

    it('возвращённая функция освобождает слот один раз', async () => {
        const sem = new RenderSemaphore(1);
        const release = await sem.acquire(far());
        release();
        release();
        const r2 = await sem.acquire(far());
        let third = false;
        void sem.acquire(far()).then(() => {
            third = true;
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(third).toBe(false);
        r2();
    });
});
