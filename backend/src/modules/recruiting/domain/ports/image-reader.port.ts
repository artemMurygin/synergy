import type { AgentRunContext } from '../../../../shared/agent-capability/agent-run-context';

export abstract class ImageReaderPort {
    /** Текст портрета со скриншота. @throws ImageUnreadableError */
    abstract read(ctx: AgentRunContext, fileId: string, question: string): Promise<string>;
}
