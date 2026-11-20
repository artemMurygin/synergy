import type { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { SyncReferenceDataUseCase } from '../../application/use-cases/sync-reference-data.use-case';
import type { Env } from '../../../../shared/config/env.schema';
import { VocalAiReferenceProcessor } from './vocal-ai-reference.processor';

function createProcessor(projectIds: string[]): {
    processor: VocalAiReferenceProcessor;
    execute: ReturnType<typeof vi.fn<SyncReferenceDataUseCase['execute']>>;
} {
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const execute = vi
        .fn<SyncReferenceDataUseCase['execute']>()
        .mockResolvedValue({ syncedProjects: projectIds, failedProjects: [] });
    const config = { get: vi.fn(() => projectIds) } as unknown as ConfigService<Env, true>;
    const processor = new VocalAiReferenceProcessor(
        { execute } as unknown as SyncReferenceDataUseCase,
        config,
        logger,
    );
    return { processor, execute };
}

describe('VocalAiReferenceProcessor', () => {
    it('syncs reference data for the configured project ids', async () => {
        const { processor, execute } = createProcessor(['p1', 'p2']);

        await processor.process();

        expect(execute).toHaveBeenCalledWith(['p1', 'p2']);
    });

    it('skips the use case when no projects are configured', async () => {
        const { processor, execute } = createProcessor([]);

        await processor.process();

        expect(execute).not.toHaveBeenCalled();
    });
});
