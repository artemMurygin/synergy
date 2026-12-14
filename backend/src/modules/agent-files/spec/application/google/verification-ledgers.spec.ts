import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';

const ctxOf = (threadId = 't1'): AgentRunContext =>
    AgentRunContext.create({ userId: 'u1', threadId });

describe('VerificationLedgers', () => {
    it('отдаёт один журнал на запуск с лимитом кругов из настроек', () => {
        const ledgers = new VerificationLedgers(3);
        const ctx = ctxOf();
        const ledger = ledgers.for(ctx);
        expect(ledgers.for(ctx)).toBe(ledger);
        expect(ledger.maxRounds).toBe(3);
    });

    it('журналы разных запусков независимы', () => {
        const ledgers = new VerificationLedgers(3);
        expect(ledgers.for(ctxOf())).not.toBe(ledgers.for(ctxOf()));
    });

    it('удаляет журнал в ctx.onFinish', async () => {
        const ledgers = new VerificationLedgers(3);
        const ctx = ctxOf();
        const first = ledgers.for(ctx);
        await ctx.finish();
        expect(ledgers.for(ctx)).not.toBe(first);
    });
});
