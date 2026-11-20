import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Call } from '../../domain/entities/call.entity';
import { toCall } from '../mappers/call-summary-dto.mapper';
import { createCardDto } from '../test-support/call-card-dto';
import { type CallFilter, type CallRepositoryPort } from '../../domain/ports/call-repository.port';
import { ListCallsUseCase } from './list-calls.use-case';

type MockedFn<T extends (...args: never[]) => unknown> = Mock<T>;

interface Fixture {
    callRepository: {
        findByFilter: MockedFn<CallRepositoryPort['findByFilter']>;
        countByFilter: MockedFn<CallRepositoryPort['countByFilter']>;
    };
    useCase: ListCallsUseCase;
}

function createFixture(calls: Call[] = []): Fixture {
    const callRepository = {
        findByFilter: vi.fn<CallRepositoryPort['findByFilter']>().mockResolvedValue(calls),
        countByFilter: vi.fn<CallRepositoryPort['countByFilter']>().mockResolvedValue(calls.length),
    };
    const useCase = new ListCallsUseCase(callRepository as unknown as CallRepositoryPort);
    return { callRepository, useCase };
}

describe('ListCallsUseCase', () => {
    const filter: CallFilter = { projectId: 'project-1', manager: 'Иванов' };

    it('delegates to CallRepositoryPort.findByFilter and returns its result', async () => {
        const call = toCall(createCardDto(1, 'project-1', { manager: 'Иванов' }));
        const { callRepository, useCase } = createFixture([call]);

        const result = await useCase.execute(filter);

        expect(callRepository.findByFilter).toHaveBeenCalledWith(filter);
        expect(callRepository.countByFilter).toHaveBeenCalledWith(filter);
        expect(result).toEqual({ calls: [call], totalCount: 1, truncated: false });
    });

    it('returns an empty list without error when nothing matches', async () => {
        const { useCase } = createFixture([]);

        const result = await useCase.execute(filter);

        expect(result).toEqual({ calls: [], totalCount: 0, truncated: false });
    });

    it('reports truncated when fewer calls are returned than the total count', async () => {
        const call = toCall(createCardDto(1, 'project-1', { manager: 'Иванов' }));
        const { callRepository, useCase } = createFixture([call]);
        callRepository.countByFilter.mockResolvedValue(5);

        const result = await useCase.execute({ ...filter, limit: 1 });

        expect(result).toEqual({ calls: [call], totalCount: 5, truncated: true });
    });

    it('reports not truncated once the requested offset has reached the last page', async () => {
        const { callRepository, useCase } = createFixture([]);
        callRepository.countByFilter.mockResolvedValue(5);

        const result = await useCase.execute({ ...filter, limit: 5, offset: 5 });

        expect(result).toEqual({ calls: [], totalCount: 5, truncated: false });
    });
});
