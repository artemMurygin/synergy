import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { createVocalAiSettings } from '../config/vocal-ai-settings.test-support';
import { JOB_NAMES } from './queue.constants';
import { VocalAiReferenceScheduler } from './vocal-ai-reference-scheduler';

describe('VocalAiReferenceScheduler', () => {
    it('registers a single cron job scheduler in Europe/Moscow', async () => {
        const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
        const settings = createVocalAiSettings({ referenceSyncCron: '15 4 * * *' });
        const scheduler = new VocalAiReferenceScheduler(
            { upsertJobScheduler } as unknown as Queue,
            settings,
        );

        await scheduler.register();

        expect(upsertJobScheduler).toHaveBeenCalledTimes(1);
        const [id, repeat, template] = upsertJobScheduler.mock.calls[0] as [
            string,
            unknown,
            { name: string },
        ];
        expect(id).toBe('vocal-ai-reference');
        expect(repeat).toEqual({ pattern: '15 4 * * *', tz: 'Europe/Moscow' });
        expect(template.name).toBe(JOB_NAMES.SYNC_REFERENCE_DATA);
    });
});
