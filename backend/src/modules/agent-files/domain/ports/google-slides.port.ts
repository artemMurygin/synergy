import type { RemoteFileId } from '../google/remote-file-id';
import type { SlideOperation } from '../google/slide-operations';

export interface SlideSummary {
    /** Номер слайда с 1. */
    number: number;
    objectId: string;
    layout: string;
    text: string;
    hasImages: boolean;
    hasCharts: boolean;
}

/** Google Slides: операции со слайдами, чтение, миниатюры. */
export abstract class GoogleSlidesPort {
    /** `images`: имя файла рабочей папки -> URL временного изображения. */
    abstract apply(input: {
        id: RemoteFileId;
        operations: SlideOperation[];
        images: Map<string, string>;
    }): Promise<{ changedSlideIds: string[] }>;
    abstract read(id: RemoteFileId): Promise<SlideSummary[]>;
    /** PNG размера LARGE. */
    abstract thumbnail(input: { id: RemoteFileId; slideObjectId: string }): Promise<Buffer>;
}
