import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ImageResizerPort, type ImageMetadata } from '../domain/ports/image-resizer.port';

const JPEG_QUALITY = 85;

@Injectable()
export class SharpImageResizer extends ImageResizerPort {
    async toJpeg(data: Buffer, maxSidePx: number): Promise<Buffer> {
        return sharp(data)
            .rotate()
            .resize({
                width: maxSidePx,
                height: maxSidePx,
                fit: 'inside',
                withoutEnlargement: true,
            })
            .jpeg({ quality: JPEG_QUALITY })
            .toBuffer();
    }

    async metadata(data: Buffer): Promise<ImageMetadata> {
        const { format, width, height } = await sharp(data).metadata();
        return { format, widthPx: width, heightPx: height };
    }
}
