import type { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import { BaseError } from '../../../shared/errors';

/** Изображение не удалось прочитать: сбой vision-модели, не изображение, файл не найден или истёк. */
export class ImageUnreadableError extends BaseError {
    readonly code = 'AGENT_FILES.IMAGE_UNREADABLE';
}

/** Контракт модуля: прочитать изображение-вложение чата в текст по вопросу к нему. */
export abstract class ReadAttachedImagePort {
    /** @throws ImageUnreadableError если текст получить не удалось. */
    abstract read(ctx: AgentRunContext, fileId: string, question: string): Promise<string>;
}
