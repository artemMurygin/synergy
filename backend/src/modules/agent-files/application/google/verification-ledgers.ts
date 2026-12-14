import type { AgentRunContext } from '../../../../shared/agent-capability';
import { VerificationLedger } from '../../domain/verification/verification-ledger';

/**
 * Реестр журналов проверки: один `VerificationLedger` на запуск, удаляется в `ctx.onFinish`.
 * Создаётся в модуле фабрикой с `reviewMaxRounds` из настроек.
 */
export class VerificationLedgers {
    private readonly runs = new WeakMap<AgentRunContext, VerificationLedger>();

    constructor(private readonly maxRounds: number) {}

    for(ctx: AgentRunContext): VerificationLedger {
        let ledger = this.runs.get(ctx);
        if (ledger === undefined) {
            ledger = new VerificationLedger(this.maxRounds);
            this.runs.set(ctx, ledger);
            ctx.onFinish(() => {
                this.runs.delete(ctx);
            });
        }
        return ledger;
    }
}
