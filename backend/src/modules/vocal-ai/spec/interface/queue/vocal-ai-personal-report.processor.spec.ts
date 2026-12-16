import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { PermanentDeliveryError } from '../../../../../shared/outbox/domain/delivery-errors';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import type { RunPersonalReportsUseCase } from '../../../application/personal-report/run-personal-reports.use-case';
import { VocalAiPersonalReportProcessor } from '../../../interface/queue/vocal-ai-personal-report.processor';

const TIMESTAMP = Date.UTC(2026, 11, 7, 6, 0, 0);

const SETTINGS = { attempts: 3, backoffMs: 60_000 } as PersonalReportSettingsPort;

function setup(
    execute: ReturnType<typeof vi.fn>,
    overrides: { opts?: object; data?: object } = {},
): {
    processor: VocalAiPersonalReportProcessor;
    logger: Record<'setContext' | 'info' | 'warn' | 'error', ReturnType<typeof vi.fn>>;
    job: Job;
    moveToDelayed: ReturnType<typeof vi.fn>;
    updateData: ReturnType<typeof vi.fn>;
} {
    const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const processor = new VocalAiPersonalReportProcessor(
        { execute } as unknown as RunPersonalReportsUseCase,
        SETTINGS,
        logger as unknown as PinoLogger,
    );
    const moveToDelayed = vi.fn().mockResolvedValue(undefined);
    const updateData = vi.fn().mockResolvedValue(undefined);
    const job = {
        id: 'j1',
        timestamp: TIMESTAMP - 24 * 3600_000,
        opts: overrides.opts ?? { prevMillis: TIMESTAMP, delay: 24 * 3600_000 },
        data: overrides.data ?? {},
        moveToDelayed,
        updateData,
    } as unknown as Job;
    return { processor, logger, job, moveToDelayed, updateData };
}

const sent = [{ departmentId: 'd1', outcome: 'sent', status: 'sent' }];

describe('VocalAiPersonalReportProcessor', () => {
    it('запускает обход с send=true на момент срабатывания cron (opts.prevMillis) и логирует итог', async () => {
        const execute = vi.fn().mockResolvedValue(sent);
        const { processor, logger, job } = setup(execute);

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP), send: true });
        expect(logger.info).toHaveBeenCalledWith(
            expect.objectContaining({ count: 1 }),
            expect.any(String),
        );
    });

    it('без prevMillis берёт job.timestamp + opts.delay', async () => {
        const execute = vi.fn().mockResolvedValue(sent);
        const { processor, job } = setup(execute, { opts: { delay: 24 * 3600_000 } });

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP), send: true });
    });

    it('исходы без retryAfterMs не бросают', async () => {
        const { processor, job } = setup(
            vi.fn().mockResolvedValue([
                { departmentId: 'd1', outcome: 'already_handled', status: 'sent' },
                { departmentId: 'd2', outcome: 'failed', status: 'failed' },
            ]),
        );

        await expect(processor.process(job, 'tok')).resolves.toBeUndefined();
    });

    it('retryAfterMs у любого отдела переносит задание на max(retryAfterMs, backoff) и считает повтор', async () => {
        const { processor, job, moveToDelayed, updateData, logger } = setup(
            vi.fn().mockResolvedValue([
                { departmentId: 'd1', outcome: 'sent', status: 'sent' },
                {
                    departmentId: 'd2',
                    outcome: 'retry_later',
                    status: 'pending',
                    retryAfterMs: 5000,
                },
            ]),
        );
        const before = Date.now();

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);

        expect(updateData).toHaveBeenCalledWith({ transientRetries: 1 });
        const [at, token] = moveToDelayed.mock.calls[0] as [number, string];
        expect(token).toBe('tok');
        expect(at).toBeGreaterThanOrEqual(before + 60_000);
        expect(at).toBeLessThanOrEqual(Date.now() + 60_000);
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('пауза растёт экспоненциально, берётся наибольший retryAfterMs', async () => {
        const { processor, job, moveToDelayed, updateData } = setup(
            vi.fn().mockResolvedValue([
                {
                    departmentId: 'd1',
                    outcome: 'retry_later',
                    status: 'pending',
                    retryAfterMs: 1000,
                },
                {
                    departmentId: 'd2',
                    outcome: 'retry_later',
                    status: 'pending',
                    retryAfterMs: 900_000,
                },
            ]),
            { data: { transientRetries: 2 } },
        );
        const before = Date.now();

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);

        expect(updateData).toHaveBeenCalledWith({ transientRetries: 3 });
        const [at] = moveToDelayed.mock.calls[0] as [number];
        expect(at).toBeGreaterThanOrEqual(before + 900_000);
    });

    it('после исчерпания повторов задание падает без переноса и пишет error', async () => {
        const { processor, job, moveToDelayed, logger } = setup(
            vi.fn().mockResolvedValue([
                {
                    departmentId: 'd1',
                    outcome: 'retry_later',
                    status: 'pending',
                    retryAfterMs: 5000,
                },
            ]),
            { data: { transientRetries: 3 } },
        );

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(UnrecoverableError);
        expect(moveToDelayed).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it('PermanentDeliveryError превращает в UnrecoverableError без повторов', async () => {
        const { processor, job, moveToDelayed, logger } = setup(
            vi.fn().mockRejectedValue(new PermanentDeliveryError('permanent')),
        );

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(UnrecoverableError);
        expect(moveToDelayed).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it('постоянный сбой отдела без переносов: задание падает UnrecoverableError после обхода', async () => {
        const { processor, job, moveToDelayed, logger } = setup(
            vi.fn().mockResolvedValue([
                {
                    departmentId: 'd1',
                    outcome: 'failed',
                    status: 'sending',
                    permanentFailure: true,
                },
                { departmentId: 'd2', outcome: 'sent', status: 'sent' },
            ]),
        );

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(UnrecoverableError);
        expect(moveToDelayed).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledWith(
            expect.objectContaining({ failedDepartmentIds: ['d1'] }),
            expect.any(String),
        );
    });

    it('постоянный сбой и перенос: отдел запоминается и исключается из повтора', async () => {
        const { processor, job, updateData } = setup(
            vi.fn().mockResolvedValue([
                {
                    departmentId: 'd1',
                    outcome: 'failed',
                    status: 'sending',
                    permanentFailure: true,
                },
                {
                    departmentId: 'd3',
                    outcome: 'retry_later',
                    status: 'pending',
                    retryAfterMs: 5000,
                },
            ]),
            { data: { transientRetries: 1, failedDepartmentIds: ['d0'] } },
        );

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);
        expect(updateData).toHaveBeenCalledWith({
            transientRetries: 2,
            failedDepartmentIds: ['d0', 'd1'],
        });
    });

    it('повтор передаёт в обход ранее сбойные отделы как исключённые', async () => {
        const execute = vi.fn().mockResolvedValue(sent);
        const { processor, job } = setup(execute, {
            data: { transientRetries: 1, failedDepartmentIds: ['d1'] },
        });

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({
            formedAt: new Date(TIMESTAMP),
            send: true,
            excludeDepartmentIds: ['d1'],
        });
    });

    it('прочие ошибки пробрасывает как есть', async () => {
        const error = new Error('boom');
        const { processor, job } = setup(vi.fn().mockRejectedValue(error));

        await expect(processor.process(job, 'tok')).rejects.toBe(error);
    });
});
