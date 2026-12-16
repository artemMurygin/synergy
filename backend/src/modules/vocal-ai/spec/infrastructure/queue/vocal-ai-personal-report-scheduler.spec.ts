import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import type { PersonalReportSettingsPort } from '../../../application/personal-report/personal-report-settings.port';
import { JOB_NAMES, QUEUE_NAMES } from '../../../infrastructure/queue/queue.constants';
import { VocalAiPersonalReportScheduler } from '../../../infrastructure/queue/vocal-ai-personal-report-scheduler';

describe('VocalAiPersonalReportScheduler', () => {
    it('регистрирует cron-планировщик в Europe/Moscow с повторами и экспоненциальным backoff', async () => {
        const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
        const settings = {
            cron: '5 9 * * *',
            attempts: 4,
            backoffMs: 1000,
        } as PersonalReportSettingsPort;
        const scheduler = new VocalAiPersonalReportScheduler(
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
        expect(id).toBe('vocal-ai-personal-report');
        expect(repeat).toEqual({ pattern: '5 9 * * *', tz: 'Europe/Moscow' });
        expect(template.name).toBe(JOB_NAMES.SEND_PERSONAL_REPORTS);
        expect(template.opts).toEqual({
            attempts: 4,
            backoff: { type: 'exponential', delay: 1000 },
        });
        expect(QUEUE_NAMES.VOCAL_AI_PERSONAL_REPORT).toBe('vocal-ai-personal-report');
    });
});
