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
import { VocalAiQualityReportProcessor } from '../../../interface/queue/vocal-ai-quality-report.processor';

const TIMESTAMP = Date.UTC(2026, 11, 7, 6, 0, 0);

function setup(execute: ReturnType<typeof vi.fn>): {
    processor: VocalAiQualityReportProcessor;
    logger: { setContext: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
    job: Job;
    moveToDelayed: ReturnType<typeof vi.fn>;
} {
    const logger = { setContext: vi.fn(), info: vi.fn() };
    const processor = new VocalAiQualityReportProcessor(
        { execute } as unknown as SendDailyQualityReportUseCase,
        logger as unknown as PinoLogger,
    );
    const moveToDelayed = vi.fn().mockResolvedValue(undefined);
    const job = {
        id: 'j1',
        // момент создания задания (предыдущий запуск) и время по расписанию отличаются на сутки
        timestamp: TIMESTAMP - 24 * 3600_000,
        opts: { prevMillis: TIMESTAMP, delay: 24 * 3600_000 },
        moveToDelayed,
    } as unknown as Job;
    return { processor, logger, job, moveToDelayed };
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
        const { processor, job } = setup(execute);
        (job as unknown as { opts: object }).opts = { delay: 24 * 3600_000 };

        await processor.process(job, 'tok');

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP) });
    });

    it('RetryLaterDeliveryError переносит задание на retryAfterMs и бросает DelayedError', async () => {
        const error = new RetryLaterDeliveryError('later', 5000);
        const { processor, job, moveToDelayed } = setup(vi.fn().mockRejectedValue(error));
        const before = Date.now();

        await expect(processor.process(job, 'tok')).rejects.toBeInstanceOf(DelayedError);

        expect(moveToDelayed).toHaveBeenCalledTimes(1);
        const [at, token] = moveToDelayed.mock.calls[0] as [number, string];
        expect(token).toBe('tok');
        expect(at).toBeGreaterThanOrEqual(before + 5000);
        expect(at).toBeLessThanOrEqual(Date.now() + 5000);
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
