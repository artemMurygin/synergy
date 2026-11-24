import { WorkspaceError, WorkspaceErrorCode } from './errors';

export const DEFAULT_CHUNK_LENGTH = 8000;
export const MAX_CHUNK_LENGTH = 20_000;

export interface Chunk {
    text: string;
    /** Смещение для следующего запроса; нет, если текст закончился. */
    nextOffset?: number;
}

/** Запрос части текста: смещение и длина (длина ограничена сверху). */
export class ChunkRequest {
    private constructor(
        readonly offset: number,
        readonly length: number,
    ) {
        Object.freeze(this);
    }

    static of(input: { offset?: number; length?: number }): ChunkRequest {
        const offset = input.offset ?? 0;
        const length = input.length ?? DEFAULT_CHUNK_LENGTH;
        if (!Number.isInteger(offset) || offset < 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'offset должен быть целым ≥ 0',
            );
        }
        if (!Number.isInteger(length) || length <= 0) {
            throw new WorkspaceError(
                WorkspaceErrorCode.InvalidSpec,
                'length должен быть целым > 0',
            );
        }
        return new ChunkRequest(offset, Math.min(length, MAX_CHUNK_LENGTH));
    }

    slice(text: string): Chunk {
        const end = this.offset + this.length;
        const part = text.slice(this.offset, end);
        return end < text.length ? { text: part, nextOffset: end } : { text: part };
    }
}
