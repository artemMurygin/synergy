import type { Job } from 'bullmq';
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
} {
    const logger = { setContext: vi.fn(), info: vi.fn() };
    const processor = new VocalAiQualityReportProcessor(
        { execute } as unknown as SendDailyQualityReportUseCase,
        logger as unknown as PinoLogger,
    );
    const job = { id: 'j1', timestamp: TIMESTAMP } as unknown as Job;
    return { processor, logger, job };
}

describe('VocalAiQualityReportProcessor', () => {
    it('передаёт в use case дату формирования из job.timestamp и логирует исход', async () => {
        const execute = vi.fn().mockResolvedValue({ outcome: 'sent' });
        const { processor, logger, job } = setup(execute);

        await processor.process(job);

        expect(execute).toHaveBeenCalledWith({ formedAt: new Date(TIMESTAMP) });
        expect(logger.info).toHaveBeenCalledWith(
            expect.objectContaining({ outcome: 'sent' }),
            expect.any(String),
        );
    });

    it('повтор того же задания получает ту же дату', async () => {
        const execute = vi.fn().mockResolvedValue({ outcome: 'already_handled' });
        const { processor, job } = setup(execute);

        await processor.process(job);
        await processor.process(job);

        expect(execute.mock.calls[0]?.[0]).toEqual(execute.mock.calls[1]?.[0]);
    });

    it.each<SendDailyQualityReportOutcome>(['already_handled', 'skipped', 'no_calls', 'failed'])(
        'исход %s не бросает',
        async (outcome) => {
            const { processor, job } = setup(vi.fn().mockResolvedValue({ outcome }));

            await expect(processor.process(job)).resolves.toBeUndefined();
        },
    );

    it('RetryLaterDeliveryError пробрасывает', async () => {
        const error = new RetryLaterDeliveryError('later', 1000);
        const { processor, job } = setup(vi.fn().mockRejectedValue(error));

        await expect(processor.process(job)).rejects.toBe(error);
    });

    it('PermanentDeliveryError пробрасывает', async () => {
        const error = new PermanentDeliveryError('permanent');
        const { processor, job } = setup(vi.fn().mockRejectedValue(error));

        await expect(processor.process(job)).rejects.toBe(error);
    });
});
