import type { JobSchedulerJson, JobSchedulerTemplateOptions, Queue, RepeatOptions } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { createVocalAiSettings } from '../config/vocal-ai-settings.test-support';
import { VocalAiSyncScheduler } from './vocal-ai-sync-scheduler';
import { JOB_NAMES } from './queue.constants';

const MINUTE_MS = 60_000;

type UpsertFn = (
    id: string,
    repeat: Omit<RepeatOptions, 'key'>,
    template: { name?: string; data?: unknown; opts?: JobSchedulerTemplateOptions },
) => Promise<void>;

type GetJobSchedulersFn = () => Promise<JobSchedulerJson[]>;
type RemoveJobSchedulerFn = (jobSchedulerId: string) => Promise<boolean>;

function createJobScheduler(key: string): JobSchedulerJson {
    return { key, name: JOB_NAMES.SYNC_PROJECT_CALLS };
}

function createScheduler(
    overrides: {
        projectIds?: string[];
        intervalMinutes?: number;
        attempts?: number;
        backoffMs?: number;
        existingSchedulerKeys?: string[];
    } = {},
): {
    scheduler: VocalAiSyncScheduler;
    upsertJobScheduler: ReturnType<typeof vi.fn<UpsertFn>>;
    getJobSchedulers: ReturnType<typeof vi.fn<GetJobSchedulersFn>>;
    removeJobScheduler: ReturnType<typeof vi.fn<RemoveJobSchedulerFn>>;
} {
    const settings = createVocalAiSettings({
        projectIds: overrides.projectIds ?? ['project-1', 'project-2'],
        syncIntervalMinutes: overrides.intervalMinutes ?? 15,
        syncAttempts: overrides.attempts ?? 4,
        syncBackoffMs: overrides.backoffMs ?? 7000,
    });
    const upsertJobScheduler = vi.fn<UpsertFn>().mockResolvedValue();
    const getJobSchedulers = vi
        .fn<GetJobSchedulersFn>()
        .mockResolvedValue((overrides.existingSchedulerKeys ?? []).map(createJobScheduler));
    const removeJobScheduler = vi.fn<RemoveJobSchedulerFn>().mockResolvedValue(true);
    const scheduler = new VocalAiSyncScheduler(
        { upsertJobScheduler, getJobSchedulers, removeJobScheduler } as unknown as Queue,
        settings,
    );
    return { scheduler, upsertJobScheduler, getJobSchedulers, removeJobScheduler };
}

describe('VocalAiSyncScheduler', () => {
    it('registers no job when projectIds is empty', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler({ projectIds: [] });

        await scheduler.register();

        expect(upsertJobScheduler).not.toHaveBeenCalled();
    });

    it('registers a separate job scheduler per project id with the interval from config', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler();

        await scheduler.register();

        expect(upsertJobScheduler).toHaveBeenCalledTimes(2);
        const ids = upsertJobScheduler.mock.calls.map((call) => call[0]);
        expect(ids).toEqual(['vocal-ai-sync:project-1', 'vocal-ai-sync:project-2']);
        for (const call of upsertJobScheduler.mock.calls) {
            const [, repeat, template] = call;
            expect(repeat).toEqual({ every: 15 * MINUTE_MS });
            expect(template.name).toBe(JOB_NAMES.SYNC_PROJECT_CALLS);
        }
    });

    it('passes the projectId of each job through to the job data', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler();

        await scheduler.register();

        const projectIds = upsertJobScheduler.mock.calls.map((call) => call[2].data);
        expect(projectIds).toEqual([{ projectId: 'project-1' }, { projectId: 'project-2' }]);
    });

    it('sets attempts and exponential backoff on each job template', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler();

        await scheduler.register();

        for (const call of upsertJobScheduler.mock.calls) {
            const template = call[2];
            expect(template.opts?.attempts).toBe(4);
            expect(template.opts?.backoff).toEqual({ type: 'exponential', delay: 7000 });
        }
    });

    it('registers no job scheduler when the project id list is empty', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler({ projectIds: [] });

        await scheduler.register();

        expect(upsertJobScheduler).not.toHaveBeenCalled();
    });

    it('removes schedulers of projects dropped from the config so a rollback actually stops them', async () => {
        const { scheduler, removeJobScheduler } = createScheduler({
            projectIds: ['project-1'],
            existingSchedulerKeys: ['vocal-ai-sync:project-1', 'vocal-ai-sync:project-2'],
        });

        await scheduler.register();

        expect(removeJobScheduler).toHaveBeenCalledTimes(1);
        expect(removeJobScheduler).toHaveBeenCalledWith('vocal-ai-sync:project-2');
    });

    it('removes every own scheduler when the project id list becomes empty', async () => {
        const { scheduler, removeJobScheduler } = createScheduler({
            projectIds: [],
            existingSchedulerKeys: ['vocal-ai-sync:project-1', 'vocal-ai-sync:project-2'],
        });

        await scheduler.register();

        expect(removeJobScheduler).toHaveBeenCalledTimes(2);
    });

    it('leaves schedulers of other queues untouched', async () => {
        const { scheduler, removeJobScheduler } = createScheduler({
            projectIds: ['project-1'],
            existingSchedulerKeys: ['vocal-ai-sync:project-1', 'deal-sync'],
        });

        await scheduler.register();

        expect(removeJobScheduler).not.toHaveBeenCalled();
    });

    it('registers idempotently under the same scheduler ids on repeated start', async () => {
        const { scheduler, upsertJobScheduler } = createScheduler();

        await scheduler.onApplicationBootstrap();
        await scheduler.onApplicationBootstrap();

        const ids = upsertJobScheduler.mock.calls.map((call) => call[0]);
        expect(ids).toEqual([
            'vocal-ai-sync:project-1',
            'vocal-ai-sync:project-2',
            'vocal-ai-sync:project-1',
            'vocal-ai-sync:project-2',
        ]);
    });
});
