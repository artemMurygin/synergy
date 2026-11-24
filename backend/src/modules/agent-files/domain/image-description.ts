import { WorkspaceError, WorkspaceErrorCode } from './errors';

/** Текстовое описание изображения от vision-модели; картинка дальше не передаётся. */
export class ImageDescription {
    private constructor(readonly text: string) {
        Object.freeze(this);
    }

    static of(raw: string): ImageDescription {
        const text = raw.trim();
        if (text.length === 0) {
            throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, 'Описание изображения пустое');
        }
        return new ImageDescription(text);
    }
}
