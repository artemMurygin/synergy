import { ImageDescription } from '../../domain/image-description';
import { VisionPort, type VisionImage } from '../../domain/ports/vision.port';

/** Двойник vision: описание «<png>» по содержимому картинки; сбой на заданных PNG. */
export class FakeVision extends VisionPort {
    readonly calls: { image: VisionImage; question?: string }[] = [];
    failOn = new Set<string>();

    describe(image: VisionImage, question?: string): Promise<ImageDescription> {
        this.calls.push({ image, question });
        const key = image.data.toString();
        if (this.failOn.has(key)) return Promise.reject(new Error('vision down'));
        return Promise.resolve(ImageDescription.of(`описание ${key}`));
    }
}
