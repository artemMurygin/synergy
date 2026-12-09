import { type ReadAttachedImagePort } from '../../agent-files/contracts/read-attached-image.port';
import type { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import { ImageReaderPort } from '../domain/ports/image-reader.port';

/** Чтение портрета со скриншота через контракт модуля `agent-files` (vision по вложению чата). */
export class AgentFilesImageReader extends ImageReaderPort {
    constructor(private readonly images: ReadAttachedImagePort) {
        super();
    }

    /** @throws ImageUnreadableError из контракта agent-files. */
    read(ctx: AgentRunContext, fileId: string, question: string): Promise<string> {
        return this.images.read(ctx, fileId, question);
    }
}
