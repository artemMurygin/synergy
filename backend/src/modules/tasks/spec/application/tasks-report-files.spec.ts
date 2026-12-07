import { describe, expect, it, vi } from 'vitest';
import {
    DOCX_MEDIA_TYPE,
    DocumentRendererPort,
    type DocumentModel,
    type TableBlock,
} from '../../../../shared/documents';
import { silentLogger } from '../../../files/application/test-doubles';
import { TasksReportDocument } from '../../application/tasks-report-document';
import { FakeUserDirectory } from '../../application/test-doubles';
import { DraftOrigin } from '../../domain/draft-origin';
import { DraftTaskItem } from '../../domain/draft-task-item';
import { GeneratedDocumentStorePort } from '../../domain/ports/generated-document-store.port';
import { TaskBatchResult } from '../../domain/task-batch-result';

class Renderer extends DocumentRendererPort {
    readonly mediaType = DOCX_MEDIA_TYPE;
    readonly extension = '.docx';
    readonly rendered: DocumentModel[] = [];
    render(doc: DocumentModel): Promise<Buffer> {
        this.rendered.push(doc);
        return Promise.resolve(Buffer.from('x'));
    }
}

class Store extends GeneratedDocumentStorePort {
    store = vi.fn(() => Promise.resolve({ sizeBytes: 1 } as never));
}

describe('TasksReportDocument: файлы', () => {
    it('показывает прикреплённые файлы задачи в колонке «Файлы»', async () => {
        const renderer = new Renderer();
        const report = new TasksReportDocument(
            renderer,
            new Store(),
            new FakeUserDirectory([{ id: 'me', login: 'me' }]),
            { now: () => new Date('2026-03-01T10:00:00Z') },
            silentLogger(),
        );
        const items = [
            DraftTaskItem.of({ title: 'A', creatorId: 'me' }),
            DraftTaskItem.of({ title: 'B', creatorId: 'me' }),
        ];
        const result = TaskBatchResult.of([
            {
                index: 1,
                status: 'created',
                taskId: 't1',
                attachments: [
                    { fileId: 'f1', name: 'КП.pdf', status: 'attached', reason: null },
                    { fileId: 'f2', name: 'Смета.xlsx', status: 'attached', reason: null },
                    {
                        fileId: 'f3',
                        name: 'Старый.doc',
                        status: 'failed',
                        reason: 'срок хранения истёк',
                    },
                ],
            },
            { index: 2, status: 'created', taskId: 't2' },
        ]);

        await report.issue({
            ownerId: 'me',
            origin: DraftOrigin.meeting({ fileId: 'm', recordingName: 'Планёрка.m4a' }),
            result,
            items,
        });

        const table = renderer.rendered[0]?.blocks.find((b): b is TableBlock => b.kind === 'table');
        expect(table?.header.at(-1)).toBe('Файлы');
        expect(table?.rows[0]?.at(-1)).toBe('КП.pdf, Смета.xlsx');
        expect(table?.rows[1]?.at(-1)).toBeNull();
    });
});
