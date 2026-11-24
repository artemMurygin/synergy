/** Уменьшение изображения перед отправкой vision-модели. */
export abstract class ImageResizerPort {
    /** JPEG, длинная сторона не больше maxSidePx, без метаданных. */
    abstract toJpeg(data: Buffer, maxSidePx: number): Promise<Buffer>;
}
