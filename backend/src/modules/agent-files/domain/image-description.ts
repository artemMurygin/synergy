import { WorkspaceError, WorkspaceErrorCode } from './errors';

/** Текстовое описание изображения от vision-модели; картинка дальше не передаётся. */
export class ImageDescription {
    private constructor(
        readonly text: string,
        /** false: вместо описания текст отказа или сбоя (файл не найден, не изображение, ошибка vision). */
        readonly readable: boolean,
    ) {
        Object.freeze(this);
    }

    /** Отказ или сбой: текст объясняет причину агенту, описания изображения нет. */
    static unreadable(message: string): ImageDescription {
        return new ImageDescription(message, false);
    }

    static of(raw: string): ImageDescription {
        const text = raw.trim();
        if (text.length === 0) {
            throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, 'Описание изображения пустое');
        }
        return new ImageDescription(text, true);
    }
}
