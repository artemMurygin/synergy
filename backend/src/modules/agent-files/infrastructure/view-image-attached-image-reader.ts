import type { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import type { ViewImageUseCase } from '../application/view-image.use-case';
import { ImageUnreadableError, ReadAttachedImagePort } from '../contracts/read-attached-image.port';

/** Контракт чтения изображения поверх ViewImageUseCase; null вместо него: vision-модель не выбрана. */
export class ViewImageAttachedImageReader extends ReadAttachedImagePort {
    constructor(private readonly viewImage: ViewImageUseCase | null) {
        super();
    }

    async read(ctx: AgentRunContext, fileId: string, question: string): Promise<string> {
        if (this.viewImage === null) {
            throw new ImageUnreadableError('Vision-модель не настроена');
        }
        const description = await this.viewImage.execute({ ctx, fileId, question });
        if (!description.readable) throw new ImageUnreadableError(description.text);
        return description.text;
    }
}
