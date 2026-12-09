import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { VOCAL_AI_CONFIG } from '../../../vocal-ai.config';
import { QualityReportSettings } from '../../../infrastructure/config/quality-report-settings';
import { JOB_NAMES, QUEUE_NAMES } from '../../../infrastructure/queue/queue.constants';
import { VocalAiQualityReportScheduler } from '../../../infrastructure/queue/vocal-ai-quality-report-scheduler';

describe('VocalAiQualityReportScheduler', () => {
    it('регистрирует cron-планировщик в Europe/Moscow с повторами и экспоненциальным backoff', async () => {
        const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
        const settings = new QualityReportSettings(
            {
                ...VOCAL_AI_CONFIG.base.qualityReport,
                chatId: null,
                cron: '5 9 * * *',
                attempts: 4,
                backoffMs: 1000,
            },
            true,
        );
        const scheduler = new VocalAiQualityReportScheduler(
            { upsertJobScheduler } as unknown as Queue,
            settings,
        );

        await scheduler.register();

        expect(upsertJobScheduler).toHaveBeenCalledTimes(1);
        const [id, repeat, template] = upsertJobScheduler.mock.calls[0] as [
            string,
            unknown,
            { name: string; opts: unknown },
        ];
        expect(id).toBe('vocal-ai-quality-report');
        expect(repeat).toEqual({ pattern: '5 9 * * *', tz: 'Europe/Moscow' });
        expect(template.name).toBe(JOB_NAMES.SEND_QUALITY_REPORT);
        expect(template.opts).toEqual({
            attempts: 4,
            backoff: { type: 'exponential', delay: 1000 },
        });
        expect(QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT).toBe('vocal-ai-quality-report');
    });
});
