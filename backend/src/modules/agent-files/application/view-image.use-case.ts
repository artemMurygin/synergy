import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import { ImageDescription } from '../domain/image-description';
import type { ImageResizerPort } from '../domain/ports/image-resizer.port';
import type { UserFilesPort } from '../domain/ports/user-files.port';
import type { VisionPort } from '../domain/ports/vision.port';

export interface ViewImageInput {
    ctx: AgentRunContext;
    fileId: string;
    question?: string;
}

const NOT_FOUND = 'Файл не найден.';
const EXPIRED = 'Срок хранения истёк.';
const NOT_IMAGE =
    'Это не изображение. Документы (xlsx, docx) читаются инструментами чтения документов, ' +
    'сначала импортируйте файл в рабочую папку.';
const UNREADABLE = 'Не удалось прочитать изображение.';

export class ViewImageUseCase {
    constructor(
        private readonly files: UserFilesPort,
        private readonly resizer: ImageResizerPort,
        private readonly vision: VisionPort,
        private readonly maxSidePx: number,
        private readonly logger: PinoLogger,
    ) {
        this.logger.setContext(ViewImageUseCase.name);
    }

    async execute(input: ViewImageInput): Promise<ImageDescription> {
        const { ctx, fileId, question } = input;
        const found = await this.files.findOwned(ctx.userId, fileId);
        if (found.status === 'not_found') return this.refuse(fileId, 'not_found', NOT_FOUND);
        if (found.status === 'expired') return this.refuse(fileId, 'expired', EXPIRED);
        if (found.file.kind !== 'image') return this.refuse(fileId, 'not_image', NOT_IMAGE);

        const original = await this.files.open(fileId);
        if (original === null) return this.refuse(fileId, 'not_found', NOT_FOUND);

        try {
            const resized = await this.resizer.toJpeg(original, this.maxSidePx);
            const description = await this.vision.describe(
                { data: resized, mediaType: 'image/jpeg' },
                question,
            );
            this.logger.info({ fileId, sizeBytes: original.length, result: 'ok' }, 'Image viewed');
            return description;
        } catch (error) {
            this.logger.warn(
                { fileId, sizeBytes: original.length, result: 'failed', err: error },
                'Image view failed',
            );
            return ImageDescription.unreadable(UNREADABLE);
        }
    }

    private refuse(fileId: string, result: string, message: string): ImageDescription {
        this.logger.info({ fileId, result }, 'Image view refused');
        return ImageDescription.unreadable(message);
    }
}
