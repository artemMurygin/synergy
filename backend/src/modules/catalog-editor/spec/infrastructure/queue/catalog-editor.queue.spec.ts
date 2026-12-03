import type { JobsOptions, Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { RequestContext } from '../../../../../shared/context/request-context';
import { recordingLogger } from '../../../../transcription/application/test-doubles';
import { CatalogEditorQueue } from '../../../infrastructure/queue/catalog-editor.queue';

type Add = (name: string, data: unknown, opts: JobsOptions) => Promise<unknown>;

interface FakeJob {
    state: string;
    remove: ReturnType<typeof vi.fn>;
}
const job = (state: string): FakeJob => ({
    state,
    remove: vi.fn().mockResolvedValue(undefined),
});

function make(
    enabled = true,
    jobs: Record<string, FakeJob> = {},
): {
    add: ReturnType<typeof vi.fn<Add>>;
    queue: CatalogEditorQueue;
    log: ReturnType<typeof recordingLogger>;
} {
    const add = vi.fn<Add>().mockResolvedValue({});
    const log = recordingLogger();
    const getJob = vi.fn((id: string) => {
        const found = new Map(Object.entries(jobs)).get(id);
        return Promise.resolve(
            found === undefined
                ? undefined
                : { getState: () => Promise.resolve(found.state), remove: found.remove },
        );
    });
    const queue = new CatalogEditorQueue({ add, getJob } as unknown as Queue, enabled, log.logger);
    return { add, queue, log };
}

describe('CatalogEditorQueue', () => {
    it('refresh-embeddings: постоянный jobId, задержка 5 с, 5 попыток, экспоненциальный повтор 30 с', async () => {
        const { add, queue } = make();

        await queue.enqueueEmbeddings();

        const [name, , opts] = add.mock.calls[0];
        expect(name).toBe('refresh-embeddings');
        expect(opts).toMatchObject({
            jobId: 'refresh-embeddings',
            delay: 5000,
            attempts: 5,
            backoff: { type: 'exponential', delay: 30000 },
        });
    });

    it('без OPENROUTER_API_KEY не ставит эмбеддинги и пишет warn', async () => {
        const { add, queue, log } = make(false);

        await queue.enqueueEmbeddings();

        expect(add).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledTimes(1);
    });

    it('rebuild-documents: jobId rebuild:<тип>:<id> и данные сущности', async () => {
        const { add, queue } = make();

        await queue.enqueueRebuild('organisation', 'org-1');

        const [name, data, opts] = add.mock.calls[0];
        expect(name).toBe('rebuild-documents');
        expect(data).toMatchObject({ entityType: 'organisation', entityId: 'org-1' });
        expect(opts.jobId).toBe('rebuild:organisation:org-1');
    });

    it('пересборка ставится и без ключа эмбеддингов', async () => {
        const { add, queue } = make(false);

        await queue.enqueueRebuild('study_format', '3');

        expect(add).toHaveBeenCalledTimes(1);
    });

    it('переносит контекст запроса в данные задачи', async () => {
        const { add, queue } = make();
        const ids = { requestId: 'r1', correlationId: 'abc' };

        await RequestContext.run(ids, () => queue.enqueueRebuild('course_kind', '2'));

        expect(add.mock.calls[0][1]).toMatchObject({ requestIds: ids });
    });

    it('пробрасывает сбой очереди', async () => {
        const { add, queue } = make();
        add.mockRejectedValue(new Error('redis down'));

        await expect(queue.enqueueRebuild('program_level', '1')).rejects.toThrow('redis down');
    });

    it('упавшая задача с тем же jobId снимается, новая ставится', async () => {
        const failed = job('failed');
        const { add, queue } = make(true, { 'refresh-embeddings': failed });

        await queue.enqueueEmbeddings();

        expect(failed.remove).toHaveBeenCalledTimes(1);
        expect(add.mock.calls[0][2].jobId).toBe('refresh-embeddings');
    });

    it('во время выполнения ставится следующая задача под соседним jobId', async () => {
        const { add, queue } = make(true, { 'rebuild:organisation:o1': job('active') });

        await queue.enqueueRebuild('organisation', 'o1');

        expect(add.mock.calls[0][2].jobId).toBe('rebuild:organisation:o1:next');
    });

    it('активная и уже ждущая следующая - ещё одна не ставится', async () => {
        const { add, queue } = make(true, {
            'rebuild:organisation:o1': job('active'),
            'rebuild:organisation:o1:next': job('waiting'),
        });

        await queue.enqueueRebuild('organisation', 'o1');

        expect(add).not.toHaveBeenCalled();
    });

    it('ждущая или отложенная задача сама подхватит свежие данные', async () => {
        const { add, queue } = make(true, { 'refresh-embeddings': job('delayed') });

        await queue.enqueueEmbeddings();

        expect(add).not.toHaveBeenCalled();
    });
});
