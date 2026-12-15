/** Формат и размеры изображения в пикселях. */
export interface ImageMetadata {
    /** Формат по содержимому: `png`, `jpeg`, `gif` и т. д. */
    readonly format: string;
    readonly widthPx: number;
    readonly heightPx: number;
}

/** Уменьшение изображения перед отправкой vision-модели. */
export abstract class ImageResizerPort {
    /** JPEG, длинная сторона не больше maxSidePx, без метаданных. */
    abstract toJpeg(data: Buffer, maxSidePx: number): Promise<Buffer>;

    /** Формат и размеры по содержимому; нечитаемое изображение — ошибка. */
    abstract metadata(data: Buffer): Promise<ImageMetadata>;
}
