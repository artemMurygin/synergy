import type { AgentRunContext } from '../../../../shared/agent-capability';

/**
 * Журнал изменённых слайдов запуска: objectId слайдов из последних операций над презентацией.
 * Используется проверкой, чтобы оценить в первую очередь изменённые слайды. Очищается в `ctx.onFinish`.
 */
export class SlideChangeJournal {
    private readonly runs = new WeakMap<AgentRunContext, Map<string, Set<string>>>();

    /** Заменяет набор изменённых слайдов файла результатом последней операции. */
    record(ctx: AgentRunContext, fileId: string, slideObjectIds: readonly string[]): void {
        let files = this.runs.get(ctx);
        if (files === undefined) {
            files = new Map();
            this.runs.set(ctx, files);
            ctx.onFinish(() => {
                this.runs.delete(ctx);
            });
        }
        files.set(fileId, new Set(slideObjectIds));
    }

    changed(ctx: AgentRunContext, fileId: string): ReadonlySet<string> {
        return this.runs.get(ctx)?.get(fileId) ?? new Set();
    }
}
