import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../../shared/config/env.schema';
import { JOB_NAMES } from './queue.constants';
import { VocalAiReferenceScheduler } from './vocal-ai-reference-scheduler';

describe('VocalAiReferenceScheduler', () => {
    it('registers a single cron job scheduler in Europe/Moscow', async () => {
        const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
        const get = vi.fn(() => '15 4 * * *');
        const config = { get } as unknown as ConfigService<Env, true>;
        const scheduler = new VocalAiReferenceScheduler(
            { upsertJobScheduler } as unknown as Queue,
            config,
        );

        await scheduler.register();

        expect(get).toHaveBeenCalledWith('VOCAL_AI_REFERENCE_SYNC_CRON', { infer: true });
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
