import { describe, expect, it } from 'vitest';
import { DraftTaskItem } from '../../domain/draft-task-item';
import { TaskBatchResult } from '../../domain/task-batch-result';
import {
    resultToStored,
    rowToDraft,
    toStoredItem,
} from '../../infrastructure/task-batch-draft.repository';

const baseRow = {
    id: 'd1',
    owner_id: 'u1',
    thread_id: 't1',
    origin: null,
    status: 'draft',
    result: null,
    created_at: 1_772_000_000_000,
};
const baseItem = {
    title: 'Подготовить КП',
    description: '',
    deadline: null,
    assigneeId: null,
    creatorId: 'u1',
    watcherIds: [],
    sourceNote: null,
};

describe('хранение файлов черновика', () => {
    it('toStoredItem сохраняет files', () => {
        const item = DraftTaskItem.of({
            title: 'Задача',
            creatorId: 'u1',
            files: [{ fileId: 'f1', name: 'a.pdf' }],
        });
        expect(toStoredItem(item).files).toEqual([{ fileId: 'f1', name: 'a.pdf' }]);
    });

    it('читает files из записи', () => {
        const draft = rowToDraft({
            ...baseRow,
            items: [{ ...baseItem, files: [{ fileId: 'f1', name: 'a.pdf' }] }],
        });
        expect(draft.items[0]?.files).toEqual([{ fileId: 'f1', name: 'a.pdf' }]);
    });

    it('запись без files читается как пустой список', () => {
        const draft = rowToDraft({ ...baseRow, items: [baseItem] });
        expect(draft.items[0]?.files).toEqual([]);
    });

    it('лишние ключи (откат/новая версия) игнорируются', () => {
        const draft = rowToDraft({ ...baseRow, items: [{ ...baseItem, future: 1 }] });
        expect(draft.items).toHaveLength(1);
    });

    it('сохраняет и читает attachments у итога', () => {
        const attachment = { fileId: 'f1', name: 'a.pdf', status: 'attached', reason: null };
        const result = TaskBatchResult.of([
            { index: 1, status: 'created', taskId: 't', attachments: [attachment as never] },
        ]);
        const stored = resultToStored(result);
        expect(stored.items[0]).toMatchObject({ attachments: [attachment] });
        const draft = rowToDraft({ ...baseRow, items: [baseItem], result: stored });
        expect(draft.result?.items[0]).toMatchObject({ attachments: [attachment] });
    });

    it('итог без attachments читается как пустой список', () => {
        const draft = rowToDraft({
            ...baseRow,
            items: [baseItem],
            result: { items: [{ index: 1, status: 'created', taskId: 't' }] },
        });
        expect(draft.result?.items[0]).toMatchObject({ attachments: [] });
    });
});
