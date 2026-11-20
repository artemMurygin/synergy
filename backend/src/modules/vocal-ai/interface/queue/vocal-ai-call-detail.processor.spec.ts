import type { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { Env } from '../../../../shared/config/env.schema';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import type { FetchCallDetailUseCase } from '../../application/use-cases/fetch-call-detail.use-case';
import { CallId } from '../../domain/value-objects/call-id.value-object';
import { VocalAiCallDetailProcessor } from './vocal-ai-call-detail.processor';

type JobStub = Pick<Job, 'id' | 'attemptsMade' | 'opts' | 'data'>;

interface Fixture {
    execute: ReturnType<typeof vi.fn<FetchCallDetailUseCase['execute']>>;
    error: MockInstance<PinoLogger['error']>;
    warn: MockInstance<PinoLogger['warn']>;
    processor: VocalAiCallDetailProcessor;
}

function createFixture(): Fixture {
    const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
    const execute = vi.fn<FetchCallDetailUseCase['execute']>().mockResolvedValue();
    const error = vi.spyOn(logger, 'error');
    const warn = vi.spyOn(logger, 'warn');
    const processor = new VocalAiCallDetailProcessor(
        { execute } as unknown as FetchCallDetailUseCase,
        logger,
        { get: vi.fn().mockReturnValue(7) } as unknown as ConfigService<Env, true>,
    );
    return { execute, error, warn, processor };
}

function createJob(attemptsMade: number, attempts: number | undefined): JobStub {
    return { id: 'j1', attemptsMade, opts: { attempts }, data: { callId: 42, projectId: 'p1' } };
}

describe('VocalAiCallDetailProcessor', () => {
    it('applies the rate limit from ConfigService to the worker on bootstrap', () => {
        const { processor } = createFixture();
        const worker = { opts: { limiter: { max: 1, duration: 1000 } } };
        Object.defineProperty(processor, 'worker', { value: worker });

        processor.onApplicationBootstrap();

        expect(worker.opts.limiter).toEqual({ max: 7, duration: 1000 });
    });

    it('runs the fetch use case for the call of its own job', async () => {
        const { execute, processor } = createFixture();

        await processor.process(createJob(0, 3));

        expect(execute).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledWith(new CallId(42), 'p1');
    });

    it('propagates use case errors so the queue retries', async () => {
        const { execute, processor } = createFixture();
        execute.mockRejectedValue(new Error('boom'));

        await expect(processor.process(createJob(0, 3))).rejects.toThrow('boom');
    });

    it('logs an error after the last attempt', () => {
        const { error, warn, processor } = createFixture();

        processor.onFailed(createJob(3, 3), new Error('boom'));

        expect(error).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalled();
    });

    it('logs only a warning while attempts remain', () => {
        const { error, warn, processor } = createFixture();

        processor.onFailed(createJob(1, 3), new Error('boom'));

        expect(warn).toHaveBeenCalledTimes(1);
        expect(error).not.toHaveBeenCalled();
    });
});
