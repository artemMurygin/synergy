import type { ImageDescription } from '../image-description';

export interface VisionImage {
    data: Buffer;
    mediaType: string;
}

/** Vision-модель: изображение (и необязательный вопрос) -> текст. Картинка дальше не уходит. */
export abstract class VisionPort {
    abstract describe(image: VisionImage, question?: string): Promise<ImageDescription>;
}
