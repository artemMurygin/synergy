import { InvalidTaskBatchError } from './task-batch-errors';

/** Итог вложения одного файла чата в задачу. */
export interface AttachOutcome {
    readonly fileId: string;
    readonly name: string;
    readonly status: 'attached' | 'failed';
    /** Причина сбоя; у `attached` — null. */
    readonly reason: string | null;
}

export const AttachOutcome = {
    attached(input: { fileId: string; name: string }): AttachOutcome {
        return Object.freeze({
            fileId: input.fileId,
            name: input.name,
            status: 'attached' as const,
            reason: null,
        });
    },
    failed(input: { fileId: string; name: string; reason: string }): AttachOutcome {
        if (input.reason.trim() === '') {
            throw new InvalidTaskBatchError('Attach failure reason must not be empty');
        }
        return Object.freeze({
            fileId: input.fileId,
            name: input.name,
            status: 'failed' as const,
            reason: input.reason,
        });
    },
};
