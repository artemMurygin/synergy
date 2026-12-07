import { describe, expect, it } from 'vitest';
import { DraftFile } from '../../domain/draft-file';
import { DraftTaskItem } from '../../domain/draft-task-item';
import { InvalidTaskBatchError } from '../../domain/task-batch-errors';

const base = { title: 'Подготовить КП', creatorId: 'owner-1' };

function files(count: number): { fileId: string; name: string }[] {
    return Array.from({ length: count }, (_, i) => ({
        fileId: `file-${String(i)}`,
        name: `f${String(i)}.pdf`,
    }));
}

describe('DraftTaskItem.of: files', () => {
    it('без files даёт пустой список', () => {
        expect(DraftTaskItem.of(base).files).toEqual([]);
    });

    it('сохраняет файлы по порядку', () => {
        const item = DraftTaskItem.of({ ...base, files: files(2) });
        expect(item.files.map((f) => f.fileId)).toEqual(['file-0', 'file-1']);
        expect(item.files[0]?.name).toBe('f0.pdf');
    });

    it('убирает повторы по fileId, оставляя первый', () => {
        const item = DraftTaskItem.of({
            ...base,
            files: [
                { fileId: 'a', name: 'one.pdf' },
                { fileId: 'a', name: 'two.pdf' },
                { fileId: 'b', name: 'three.pdf' },
            ],
        });
        expect(item.files).toEqual([
            { fileId: 'a', name: 'one.pdf' },
            { fileId: 'b', name: 'three.pdf' },
        ]);
    });

    it('по умолчанию допускает 10 файлов, 11 отклоняет', () => {
        expect(DraftTaskItem.of({ ...base, files: files(10) }).files).toHaveLength(10);
        expect(() => DraftTaskItem.of({ ...base, files: files(11) })).toThrow(
            InvalidTaskBatchError,
        );
    });

    it('учитывает maxFilesPerTask фабрики', () => {
        expect(() => DraftTaskItem.of({ ...base, files: files(3) }, 2)).toThrow(
            InvalidTaskBatchError,
        );
        expect(DraftTaskItem.of({ ...base, files: files(2) }, 2).files).toHaveLength(2);
    });

    it('повторы не считаются в лимит', () => {
        const dup = [...files(2), ...files(2)];
        expect(DraftTaskItem.of({ ...base, files: dup }, 2).files).toHaveLength(2);
    });

    it('отклоняет пустые fileId и name', () => {
        expect(() =>
            DraftTaskItem.of({ ...base, files: [{ fileId: ' ', name: 'a.pdf' }] }),
        ).toThrow(InvalidTaskBatchError);
        expect(() =>
            DraftTaskItem.of({ ...base, files: [{ fileId: 'a', name: '' }] }),
        ).toThrow(InvalidTaskBatchError);
    });

    it('список и DraftFile неизменяемы', () => {
        const item = DraftTaskItem.of({ ...base, files: files(1) });
        expect(Object.isFrozen(item.files)).toBe(true);
        expect(Object.isFrozen(item.files[0])).toBe(true);
        expect(Object.isFrozen(DraftFile.of({ fileId: 'a', name: 'b' }))).toBe(true);
    });
});
