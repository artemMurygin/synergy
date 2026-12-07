import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { RecalcRegistry } from '../domain/recalc-registry';

/** Выдаёт реестр пересчётов на запуск; живёт, пока жив `ctx`. */
@Injectable()
export class RecalcRegistries {
    private readonly runs = new WeakMap<AgentRunContext, RecalcRegistry>();

    forRun(ctx: AgentRunContext): RecalcRegistry {
        let registry = this.runs.get(ctx);
        if (registry === undefined) {
            registry = new RecalcRegistry();
            this.runs.set(ctx, registry);
        }
        return registry;
    }
}
