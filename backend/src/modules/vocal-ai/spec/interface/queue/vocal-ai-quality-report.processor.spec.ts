import { DelayedError, UnrecoverableError, type Job } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import {
    PermanentDeliveryError,
    RetryLaterDeliveryError,
} from '../../../../../shared/outbox/domain/delivery-errors';
import type {
    SendDailyQualityReportOutcome,
    SendDailyQualityReportUseCase,
} from '../../../application/quality-report/send-daily-quality-report.use-case';
import type { QualityReportSettings } from '../../../infrastructure/config/quality-report-settings';
import { VocalAiQualityReportProcessor } from '../../../interface/queue/vocal-ai-quality-report.processor';

const TIMESTAMP = Date.UTC(2026, 11, 7, 6, 0, 0);

const SETTINGS = { attempts: 3, backoffMs: 60_000 } as QualityReportSettings;

function setup(
    execute: ReturnType<typeof vi.fn>,
    overrides: { opts?: object; data?: object } = {},
): {
    processor: VocalAiQualityReportProcessor;
    logger: Record<'setContext' | 'info' | 'warn' | 'error', ReturnType<typeof vi.fn>>;
    job: Job;
    moveToDelayed: ReturnType<typeof vi.fn>;
    updateData: ReturnType<typeof vi.fn>;
} {
    const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const processor = new VocalAiQualityReportProcessor(
        { execute } as unknown as SendDailyQualityReportUseCase,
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

describe('VocalAiQualityReportProcessor', () => {
    it('передаёт в use case дату формирования по расписанию (opts.prevMillis, не job.timestamp) и логирует исход', async () => {
        const execute = vi.fn().mockResolvedValue({ outcome: 'sent' });
        const { processor, logger, job } = setup(execute);

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP) });
        expect(logger.info).toHaveBeenCalledWith(
            expect.objectContaining({ outcome: 'sent' }),
            expect.any(String),
        );
    });

    it('повтор того же задания получает ту же дату', async () => {
        const execute = vi.fn().mockResolvedValue({ outcome: 'already_handled' });
        const { processor, job } = setup(execute);

        await processor.process(job, 'tok');
        await processor.process(job, 'tok');

        expect(execute.mock.calls[0]?.[0]).toEqual(execute.mock.calls[1]?.[0]);
    });

    it.each<SendDailyQualityReportOutcome>(['already_handled', 'skipped', 'no_calls', 'failed'])(
        'исход %s не бросает',
        async (outcome) => {
            const { processor, job } = setup(vi.fn().mockResolvedValue({ outcome }));

            await expect(processor.process(job, 'tok')).resolves.toBeUndefined();
        },
    );

    it('без prevMillis берёт job.timestamp + opts.delay', async () => {
        const execute = vi.fn().mockResolvedValue({ outcome: 'sent' });
        const { processor, job } = setup(execute, { opts: { delay: 24 * 3600_000 } });

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP) });
    });

    it('RetryLaterDeliveryError переносит задание на max(retryAfterMs, backoff) и считает повтор', async () => {
        const error = new RetryLaterDeliveryError('later', 5000);
        const { processor, job, moveToDelayed, updateData, logger } = setup(
            vi.fn().mockRejectedValue(error),
        );
        const before = Date.now();

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);

        expect(updateData).toHaveBeenCalledWith({ transientRetries: 1 });
        expect(moveToDelayed).toHaveBeenCalledTimes(1);
        const [at, token] = moveToDelayed.mock.calls[0] as [number, string];
        expect(token).toBe('tok');
        expect(at).toBeGreaterThanOrEqual(before + 60_000);
        expect(at).toBeLessThanOrEqual(Date.now() + 60_000);
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('пауза растёт экспоненциально с числом повторов', async () => {
        const error = new RetryLaterDeliveryError('later', 5000);
        const { processor, job, moveToDelayed, updateData } = setup(
            vi.fn().mockRejectedValue(error),
            { data: { transientRetries: 2 } },
        );
        const before = Date.now();

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);

        expect(updateData).toHaveBeenCalledWith({ transientRetries: 3 });
        const [at] = moveToDelayed.mock.calls[0] as [number];
        expect(at).toBeGreaterThanOrEqual(before + 240_000);
    });

    it('после исчерпания повторов задание падает без переноса и пишет error', async () => {
        const error = new RetryLaterDeliveryError('later', 5000);
        const { processor, job, moveToDelayed, logger } = setup(vi.fn().mockRejectedValue(error), {
            data: { transientRetries: 3 },
        });

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(UnrecoverableError);
        expect(moveToDelayed).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledTimes(1);
    });

    it('PermanentDeliveryError превращает в UnrecoverableError без повторов', async () => {
        const error = new PermanentDeliveryError('permanent');
        const { processor, job, moveToDelayed } = setup(vi.fn().mockRejectedValue(error));

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(UnrecoverableError);
        expect(moveToDelayed).not.toHaveBeenCalled();
    });

    it('прочие ошибки пробрасывает как есть', async () => {
        const error = new Error('boom');
        const { processor, job } = setup(vi.fn().mockRejectedValue(error));

        await expect(processor.process(job, 'tok')).rejects.toBe(error);
    });
});
