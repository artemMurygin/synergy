import { Global, Module, type INestApplication } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../app.module';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { InMemoryTransactionRunner } from '../../database/postgres/testing/in-memory-transaction-runner';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import { GetEssayCheckUseCase } from './application/get-essay-check.use-case';
import { ProcessEssayCheckUseCase } from './application/process-essay-check.use-case';
import { PurgeEssayChecksUseCase } from './application/purge-essay-checks.use-case';
import { RenderEssayCheckReportUseCase } from './application/render-essay-check-report.use-case';
import { SubmitEssayCheckUseCase } from './application/submit-essay-check.use-case';
import {
    ESSAY_CHECK_QUEUE,
    ESSAY_CHECK_RATE_LIMITER,
    ESSAY_CHECK_REPOSITORY,
    ESSAY_CHECK_SETTINGS,
    ESSAY_GRADER,
    ESSAY_REPORT_RENDERER,
    ESSAY_TEXT_EXTRACTOR,
} from './essay-check.tokens';
import { EssayCheckModule } from './essay-check.module';
import { BullmqEssayCheckQueue } from './infrastructure/queue/bullmq-essay-check.queue';
import { ESSAY_CHECK_QUEUE_NAME } from './infrastructure/queue/essay-check-queue.constants';
import { EssayCheckMaintenance } from './infrastructure/queue/essay-check-maintenance';
import { EssayCheckQueueModule } from './infrastructure/queue/essay-check-queue.module';
import { EssayCheckWorker } from './infrastructure/queue/essay-check.worker';
import { OpenRouterEssayGrader } from './infrastructure/openrouter/openrouter-essay-grader';
import { UnlimitedEssayCheckRateLimiter } from './infrastructure/rate-limit/unlimited-essay-check-rate-limiter';
import { RedisEssayCheckRateLimiter } from './infrastructure/redis/redis-essay-check-rate-limiter';
import { SlonikEssayCheckRepository } from './infrastructure/persistence/slonik-essay-check.repository';
import { EssayCheckController } from './interface/http/essay-check.controller';

const values: Record<string, unknown> = {
    OPENROUTER_API_KEY: 'sk-or-test',
    OPENROUTER_BASE_URL: 'https://openrouter.test/api/v1',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: 6399,
    REDIS_DB: 0,
};

@Global()
@Module({
    providers: [{ provide: ConfigService, useValue: { get: (key: string) => values[key] } }],
    exports: [ConfigService],
})
class FakeInfrastructureModule {}

@Module({
    providers: [{ provide: TransactionRunnerPort, useValue: new InMemoryTransactionRunner() }],
    exports: [TransactionRunnerPort],
})
class FakePostgresModule {}

const queueToken = getQueueToken(ESSAY_CHECK_QUEUE_NAME);

@Module({
    providers: [{ provide: queueToken, useValue: { add: vi.fn() } }],
    exports: [queueToken],
})
class FakeQueueModule {}

describe('EssayCheckModule', () => {
    let app: INestApplication | undefined;

    async function createApp(): Promise<INestApplication> {
        const moduleRef = await Test.createTestingModule({
            imports: [
                FakeInfrastructureModule,
                LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
                EssayCheckModule,
            ],
        })
            .overrideModule(PostgresModule)
            .useModule(FakePostgresModule)
            .overrideModule(EssayCheckQueueModule)
            .useModule(FakeQueueModule)
            // Without Redis the worker and the cron scheduler are not started.
            .overrideProvider(EssayCheckWorker)
            .useValue({})
            .overrideProvider(EssayCheckMaintenance)
            .useValue({})
            .compile();
        const nestApp = moduleRef.createNestApplication({ logger: false });
        await nestApp.init();
        return nestApp;
    }

    afterEach(async () => {
        await app?.close();
        app = undefined;
        delete values.APP_ENV;
    });

    it('is imported by AppModule', () => {
        const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) as unknown[];

        expect(imports).toContain(EssayCheckModule);
    });

    it('serves the essay-check controller', () => {
        const controllers: unknown = Reflect.getMetadata(
            MODULE_METADATA.CONTROLLERS,
            EssayCheckModule,
        );

        expect(controllers).toEqual([EssayCheckController]);
    });

    it('builds the use cases and adapters from the ESSAY_CHECK_* settings', async () => {
        values.APP_ENV = 'prod';
        app = await createApp();

        expect(app.get(SubmitEssayCheckUseCase)).toBeInstanceOf(SubmitEssayCheckUseCase);
        expect(app.get(GetEssayCheckUseCase)).toBeInstanceOf(GetEssayCheckUseCase);
        expect(app.get(RenderEssayCheckReportUseCase)).toBeInstanceOf(
            RenderEssayCheckReportUseCase,
        );
        expect(app.get(ProcessEssayCheckUseCase)).toBeInstanceOf(ProcessEssayCheckUseCase);
        expect(app.get(PurgeEssayChecksUseCase)).toBeInstanceOf(PurgeEssayChecksUseCase);
        expect(app.get(ESSAY_CHECK_REPOSITORY)).toBeInstanceOf(SlonikEssayCheckRepository);
        expect(app.get(ESSAY_CHECK_QUEUE)).toBeInstanceOf(BullmqEssayCheckQueue);
        expect(app.get(ESSAY_CHECK_RATE_LIMITER)).toBeInstanceOf(RedisEssayCheckRateLimiter);
        expect(app.get(ESSAY_GRADER)).toBeInstanceOf(OpenRouterEssayGrader);
        expect(app.get(ESSAY_TEXT_EXTRACTOR)).toBeDefined();
        expect(app.get(ESSAY_REPORT_RENDERER)).toBeDefined();
        expect(app.get(ESSAY_CHECK_SETTINGS)).toEqual({
            modelName: 'anthropic/claude-sonnet-4.5',
            llmTimeoutMs: 90_000,
            maxFileBytes: 10 * 1024 * 1024,
            rateLimit: 5,
            rateWindowMinutes: 60,
            retentionDays: 3,
            staleMinutes: 10,
        });
    });

    it('does not limit submissions on a dev stand', async () => {
        values.APP_ENV = 'dev';
        app = await createApp();

        expect(app.get(ESSAY_CHECK_RATE_LIMITER)).toBeInstanceOf(UnlimitedEssayCheckRateLimiter);
        expect(app.get(ESSAY_CHECK_SETTINGS)).toMatchObject({ rateLimit: null });
    });

    it('registers the three routes', async () => {
        app = await createApp();
        await app.listen(0, '127.0.0.1');
        const base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

        const get = await fetch(`${base}/essay-checks/not-a-uuid`);
        const report = await fetch(`${base}/essay-checks/not-a-uuid/report.pdf`);
        const post = await fetch(`${base}/essay-checks`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        });

        expect(await get.json()).toMatchObject({ code: 'ESSAY_CHECK_NOT_FOUND' });
        expect(await report.json()).toMatchObject({ code: 'ESSAY_CHECK_NOT_FOUND' });
        expect(post.status).toBe(400);
        expect(await post.json()).toMatchObject({ code: 'ESSAY_CHECK_INVALID_INPUT' });
    });
});
