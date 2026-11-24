import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { PublishedFileRegistry } from '../domain/ports/published-file-registry';

/** Реестр одного запуска: ключ `имя + хэш содержимого` -> fileId. */
export class InMemoryPublishedFileRegistry extends PublishedFileRegistry {
    private readonly ids = new Map<string, string>();

    find(name: string, contentHash: string): string | undefined {
        return this.ids.get(keyOf(name, contentHash));
    }

    remember(name: string, contentHash: string, fileId: string): void {
        this.ids.set(keyOf(name, contentHash), fileId);
    }
}

/** Выдаёт реестр публикаций на запуск; живёт, пока жив `ctx`. */
@Injectable()
export class PublishedFileRegistries {
    private readonly runs = new WeakMap<AgentRunContext, PublishedFileRegistry>();

    forRun(ctx: AgentRunContext): PublishedFileRegistry {
        let registry = this.runs.get(ctx);
        if (registry === undefined) {
            registry = new InMemoryPublishedFileRegistry();
            this.runs.set(ctx, registry);
        }
        return registry;
    }
}

function keyOf(name: string, contentHash: string): string {
    return `${contentHash}\u0000${name}`;
}
