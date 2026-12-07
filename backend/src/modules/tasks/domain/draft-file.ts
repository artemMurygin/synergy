import { InvalidTaskBatchError } from './task-batch-errors';

export interface DraftFileInput {
    fileId: string;
    name: string;
}

/** Файл чата, выбранный для вложения в задачу черновика. Имя хранится для карточки. */
export interface DraftFile {
    readonly fileId: string;
    readonly name: string;
}

export const DraftFile = {
    of(input: DraftFileInput): DraftFile {
        if (input.fileId.trim() === '') {
            throw new InvalidTaskBatchError('Draft file id must not be empty');
        }
        if (input.name.trim() === '') {
            throw new InvalidTaskBatchError('Draft file name must not be empty');
        }
        return Object.freeze({ fileId: input.fileId, name: input.name });
    },
};
