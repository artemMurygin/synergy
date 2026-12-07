import { describe, expect, it } from 'vitest';
import { AttachOutcome } from '../../domain/attach-outcome';
import { InvalidTaskBatchError } from '../../domain/task-batch-errors';

describe('AttachOutcome', () => {
    it('attached: статус attached, причины нет', () => {
        const outcome = AttachOutcome.attached({ fileId: 'f1', name: 'a.pdf' });
        expect(outcome).toEqual({ fileId: 'f1', name: 'a.pdf', status: 'attached', reason: null });
        expect(Object.isFrozen(outcome)).toBe(true);
    });

    it('failed: статус failed и причина', () => {
        const outcome = AttachOutcome.failed({
            fileId: 'f1',
            name: 'a.pdf',
            reason: 'срок хранения истёк',
        });
        expect(outcome).toEqual({
            fileId: 'f1',
            name: 'a.pdf',
            status: 'failed',
            reason: 'срок хранения истёк',
        });
    });

    it('failed: пустая причина отклоняется', () => {
        expect(() => AttachOutcome.failed({ fileId: 'f1', name: 'a.pdf', reason: '  ' })).toThrow(
            InvalidTaskBatchError,
        );
    });
});
