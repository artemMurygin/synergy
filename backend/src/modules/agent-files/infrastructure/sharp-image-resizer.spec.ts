import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { SharpImageResizer } from './sharp-image-resizer';

const png = (width: number, height: number): Promise<Buffer> =>
    sharp({ create: { width, height, channels: 3, background: { r: 200, g: 10, b: 10 } } })
        .png()
        .toBuffer();

describe('SharpImageResizer', () => {
    const resizer = new SharpImageResizer();

    it('downscales the long side to the limit keeping the aspect ratio', async () => {
        const out = await resizer.toJpeg(await png(4000, 2000), 1000);

        const meta = await sharp(out).metadata();
        expect(meta.width).toBe(1000);
        expect(meta.height).toBe(500);
        expect(meta.format).toBe('jpeg');
    });

    it('downscales a portrait image by its height', async () => {
        const out = await resizer.toJpeg(await png(1000, 3000), 1500);

        const meta = await sharp(out).metadata();
        expect(meta.height).toBe(1500);
        expect(meta.width).toBe(500);
    });

    it('does not enlarge small images', async () => {
        const out = await resizer.toJpeg(await png(300, 200), 2000);

        const meta = await sharp(out).metadata();
        expect(meta.width).toBe(300);
        expect(meta.height).toBe(200);
    });

    it('strips metadata (EXIF)', async () => {
        const withExif = await sharp(await png(100, 100))
            .withExif({ IFD0: { Copyright: 'secret' } })
            .jpeg()
            .toBuffer();
        expect((await sharp(withExif).metadata()).exif).toBeDefined();

        const out = await resizer.toJpeg(withExif, 2000);

        expect((await sharp(out).metadata()).exif).toBeUndefined();
    });

    it('rejects data that is not an image', async () => {
        await expect(resizer.toJpeg(Buffer.from('not an image'), 2000)).rejects.toThrow();
    });

    it('metadata: формат и размеры по содержимому', async () => {
        expect(await resizer.metadata(await png(300, 200))).toEqual({
            format: 'png',
            widthPx: 300,
            heightPx: 200,
        });
        const jpeg = await sharp(await png(40, 20))
            .jpeg()
            .toBuffer();
        expect(await resizer.metadata(jpeg)).toMatchObject({ format: 'jpeg', widthPx: 40 });
    });

    it('metadata: не изображение — ошибка', async () => {
        await expect(resizer.metadata(Buffer.from('not an image'))).rejects.toThrow();
    });
});
