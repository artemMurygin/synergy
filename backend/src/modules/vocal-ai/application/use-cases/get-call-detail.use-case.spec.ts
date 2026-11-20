import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Call } from '../../domain/entities/call.entity';
import { CallGroupScore } from '../../domain/entities/call-group-score.entity';
import { CallMetricScore } from '../../domain/entities/call-metric-score.entity';
import { CallSummary } from '../../domain/entities/call-summary.entity';
import { CallTag } from '../../domain/entities/call-tag.entity';
import { CallNotFoundError } from '../../domain/errors';
import {
    type CallReferenceNames,
    type CallRepositoryPort,
} from '../../domain/ports/call-repository.port';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { toCall } from '../mappers/call-summary-dto.mapper';
import { createCardDto } from '../test-support/call-card-dto';
import { GetCallDetailUseCase } from './get-call-detail.use-case';

function buildCall(): Call {
    const call = toCall(createCardDto(42));
    call.replaceChildren(
        [
            new CallMetricScore({
                callId: 42,
                metricId: 'm-1',
                metricGroupId: 'g-1',
                scoreValue: 5,
                maxScore: 5,
                isSumScore: false,
                reason: null,
                recommendations: null,
                isException: false,
                citations: [],
                editedBy: null,
                editedAt: null,
            }),
        ],
        [new CallGroupScore({ callId: 42, groupId: 'g-1', scoreSum: 5, scoreSumMax: 5 })],
        [new CallTag({ callId: 42, tagId: 't-1', tagValueId: 'tv-1' })],
        [new CallSummary({ callId: 42, summaryTypeId: 's-1', summaryText: 'Текст саммари' })],
    );
    return call;
}

function names(overrides: Partial<CallReferenceNames> = {}): CallReferenceNames {
    return {
        metricTitles: new Map([['m-1', 'Приветствие']]),
        groupNames: new Map([['g-1', 'Начало разговора']]),
        tagTitles: new Map([['t-1', 'Жалоба']]),
        tagValues: new Map([['tv-1', { value: 'да', description: 'клиент жалуется' }]]),
        summaryTitles: new Map([['s-1', 'Итог']]),
        ...overrides,
    };
}

function createFixture(
    calls: Call[] = [buildCall()],
    referenceNames: CallReferenceNames = names(),
): {
    callRepository: {
        findByFilter: Mock<CallRepositoryPort['findByFilter']>;
        findReferenceNames: Mock<CallRepositoryPort['findReferenceNames']>;
    };
    useCase: GetCallDetailUseCase;
} {
    const callRepository = {
        findByFilter: vi.fn<CallRepositoryPort['findByFilter']>().mockResolvedValue(calls),
        findReferenceNames: vi
            .fn<CallRepositoryPort['findReferenceNames']>()
            .mockResolvedValue(referenceNames),
    };
    const useCase = new GetCallDetailUseCase(callRepository as unknown as CallRepositoryPort);
    return { callRepository, useCase };
}

describe('GetCallDetailUseCase', () => {
    it('returns metrics, group scores, tags and summaries with names from the reference data', async () => {
        const { callRepository, useCase } = createFixture();

        const result = await useCase.execute(new CallId(42));

        expect(callRepository.findReferenceNames).toHaveBeenCalledWith(new CallId(42));
        expect(result.metricScores.map((item) => item.title)).toEqual(['Приветствие']);
        expect(result.groupScores).toHaveLength(1);
        expect(result.groupScores[0].name).toBe('Начало разговора');
        expect(result.groupScores[0].score.scoreSum).toBe(5);
        expect(result.tags[0]).toMatchObject({
            title: 'Жалоба',
            value: 'да',
            description: 'клиент жалуется',
        });
        expect(result.summaries[0].title).toBe('Итог');
        expect(result.summaries[0].summary.summaryText).toBe('Текст саммари');
        expect(result.totalScore).toBe(80);
        expect(result.maxScore).toBe(100);
        expect(result).not.toHaveProperty('transcriptLines');
    });

    it('uses null names for ids missing from the reference data', async () => {
        const { useCase } = createFixture(
            [buildCall()],
            names({
                metricTitles: new Map(),
                groupNames: new Map(),
                tagTitles: new Map(),
                tagValues: new Map(),
                summaryTitles: new Map(),
            }),
        );

        const result = await useCase.execute(new CallId(42));

        expect(result.metricScores[0].title).toBeNull();
        expect(result.groupScores[0].name).toBeNull();
        expect(result.tags[0]).toMatchObject({ title: null, value: null, description: null });
        expect(result.summaries[0].title).toBeNull();
    });

    it('throws an explicit not-found error for an unknown callId without loading names', async () => {
        const { callRepository, useCase } = createFixture([]);

        await expect(useCase.execute(new CallId(999))).rejects.toThrow(CallNotFoundError);
        expect(callRepository.findReferenceNames).not.toHaveBeenCalled();
    });
});
