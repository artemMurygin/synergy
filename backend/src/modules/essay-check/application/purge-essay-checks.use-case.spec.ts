import { describe, expect, it } from 'vitest';
import { PurgeEssayChecksUseCase } from './purge-essay-checks.use-case';
import { InMemoryEssayCheckRepository } from './test-doubles';

describe('PurgeEssayChecksUseCase', () => {
    it('deletes expired and fails stale checks', async () => {
        const repository = new InMemoryEssayCheckRepository();
        repository.deleteExpiredResult = 3;
        repository.failStaleResult = 2;
        const useCase = new PurgeEssayChecksUseCase({ repository, staleMinutes: 10 });
        const now = new Date('2026-01-10T03:30:00Z');
        const result = await useCase.execute({ now });
        expect(result).toEqual({ deleted: 3, markedFailed: 2 });
        expect(repository.deleteExpiredCalls).toEqual([now]);
        expect(repository.failStaleCalls).toEqual([{ now, staleMinutes: 10 }]);
    });
});
