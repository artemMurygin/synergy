import type { Job } from 'bullmq';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { RequestContext } from '../../../../../shared/context/request-context';
import { GracefulWorkerHost } from '../../../../../shared/queue/graceful-worker-host';
import { PRICE_POLICY_RAG_CONFIG } from '../../../../price-policy-rag/price-policy-rag.config';
import { recordingLogger } from '../../../../transcription/application/test-doubles';
import { CatalogEditorWorker } from '../../../infrastructure/queue/catalog-editor.worker';

const job = (name: string, data: unknown): Job => ({ id: 'j1', name, data }) as unknown as Job;

function make(): {
    worker: CatalogEditorWorker;
    refresh: Mock<() => Promise<void>>;
    rebuild: Mock<() => Promise<void>>;
} {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const rebuild = vi.fn().mockResolvedValue(undefined);
    const worker = new CatalogEditorWorker(
        { execute: refresh },
        { execute: rebuild },
        recordingLogger().logger,
    );
    return { worker, refresh, rebuild };
}

describe('CatalogEditorWorker', () => {
    it('это GracefulWorkerHost', () => {
        expect(make().worker).toBeInstanceOf(GracefulWorkerHost);
    });

    it('refresh-embeddings вызывает расчёт с моделью из конфига', async () => {
        const { worker, refresh, rebuild } = make();

        await worker.process(job('refresh-embeddings', {}));

        expect(refresh).toHaveBeenCalledWith({
            model: PRICE_POLICY_RAG_CONFIG.base.embeddingModel,
        });
        expect(rebuild).not.toHaveBeenCalled();
    });

    it('rebuild-documents вызывает пересборку сущности', async () => {
        const { worker, rebuild, refresh } = make();

        await worker.process(
            job('rebuild-documents', { entityType: 'organisation', entityId: 'org-1' }),
        );

        expect(rebuild).toHaveBeenCalledWith({ entityType: 'organisation', entityId: 'org-1' });
        expect(refresh).not.toHaveBeenCalled();
    });

    it('пробрасывает ошибку use case, чтобы BullMQ повторил задачу', async () => {
        const { worker, refresh } = make();
        refresh.mockRejectedValue(new Error('rate limit'));

        await expect(worker.process(job('refresh-embeddings', {}))).rejects.toThrow('rate limit');
    });

    it('восстанавливает контекст запроса из данных задачи', async () => {
        const { worker, rebuild } = make();
        const seen: unknown[] = [];
        rebuild.mockImplementation(() => {
            seen.push(RequestContext.getIds());
            return Promise.resolve();
        });
        const ids = { requestId: 'r1', correlationId: 'abc' };

        await worker.process(
            job('rebuild-documents', {
                entityType: 'study_format',
                entityId: '3',
                requestIds: ids,
            }),
        );

        expect(seen).toEqual([ids]);
    });

    it('отклоняет неверные данные пересборки без вызова use case', async () => {
        const { worker, rebuild } = make();

        await expect(
            worker.process(job('rebuild-documents', { entityType: 'nope', entityId: '1' })),
        ).rejects.toThrow('Invalid catalog editor job payload');
        expect(rebuild).not.toHaveBeenCalled();
    });

    it('отклоняет неизвестную задачу', async () => {
        const { worker } = make();

        await expect(worker.process(job('other', {}))).rejects.toThrow(
            'Unknown catalog editor job',
        );
    });
});
