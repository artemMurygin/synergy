import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionBusyError } from '../../domain/errors';
import { ExecutionSlots } from '../../domain/execution-slots';

describe('ExecutionSlots', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('grants at most maxConcurrent slots and serves the queue FIFO', async () => {
        const slots = new ExecutionSlots(2);
        const order: string[] = [];
        const r1 = await slots.acquire(1000);
        await slots.acquire(1000);
        const p3 = slots.acquire(1000).then((r) => {
            order.push('3');
            return r;
        });
        const p4 = slots.acquire(1000).then((r) => {
            order.push('4');
            return r;
        });
        await vi.advanceTimersByTimeAsync(10);
        expect(order).toEqual([]);

        r1();
        await vi.advanceTimersByTimeAsync(0);
        expect(order).toEqual(['3']);

        (await p3)();
        await vi.advanceTimersByTimeAsync(0);
        expect(order).toEqual(['3', '4']);
        (await p4)();
    });

    it('throws ExecutionBusyError after the wait expires', async () => {
        const slots = new ExecutionSlots(1);
        await slots.acquire(1000);
        const waiting = slots.acquire(500);
        const assertion = expect(waiting).rejects.toThrow(ExecutionBusyError);

        await vi.advanceTimersByTimeAsync(500);

        await assertion;
        await expect(slots.acquire(0)).rejects.toThrow('сервис файлов занят, повторите позже');
    });

    it('release is idempotent', async () => {
        const slots = new ExecutionSlots(1);
        const release = await slots.acquire(100);
        release();
        release();

        const first = await slots.acquire(100);
        const second = slots.acquire(100);
        const assertion = expect(second).rejects.toThrow(ExecutionBusyError);
        await vi.advanceTimersByTimeAsync(100);
        await assertion;
        first();
    });

    it('a timed-out waiter does not take a later slot', async () => {
        const slots = new ExecutionSlots(1);
        const holder = await slots.acquire(100);
        const gone = slots.acquire(50);
        const assertion = expect(gone).rejects.toThrow(ExecutionBusyError);
        await vi.advanceTimersByTimeAsync(50);
        await assertion;

        holder();
        const next = await slots.acquire(10);
        expect(typeof next).toBe('function');
    });
});
