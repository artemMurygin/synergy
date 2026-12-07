import { describe, expect, it } from 'vitest';
import { AttachOutcome } from '../../domain/attach-outcome';
import { TaskBatchResult } from '../../domain/task-batch-result';

describe('TaskBatchResult: attachments', () => {
    it('хранит итоги вложений созданной задачи', () => {
        const attachments = [
            AttachOutcome.attached({ fileId: 'f1', name: 'a.pdf' }),
            AttachOutcome.failed({ fileId: 'f2', name: 'b.pdf', reason: 'файл не найден' }),
        ];
        const result = TaskBatchResult.of([
            { index: 1, status: 'created', taskId: 't1', attachments },
        ]);
        const item = result.items[0];
        expect(item?.status === 'created' && item.attachments).toEqual(attachments);
        expect(result.createdCount).toBe(1);
    });

    it('итог без поля attachments читается как пустой список', () => {
        const result = TaskBatchResult.of([{ index: 1, status: 'created', taskId: 't1' }]);
        const item = result.items[0];
        expect(item?.status === 'created' && item.attachments).toEqual([]);
    });

    it('список вложений неизменяем', () => {
        const result = TaskBatchResult.of([
            {
                index: 1,
                status: 'created',
                taskId: 't1',
                attachments: [AttachOutcome.attached({ fileId: 'f1', name: 'a.pdf' })],
            },
        ]);
        const item = result.items[0];
        expect(item?.status === 'created' && Object.isFrozen(item.attachments)).toBe(true);
    });
});
