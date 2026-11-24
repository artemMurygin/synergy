import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { TransactionRunnerPort } from '../../database/postgres/transaction-runner.port';
import type { Env } from '../../shared/config/env.schema';
import { GetEssayCheckUseCase } from './application/get-essay-check.use-case';
import { ProcessEssayCheckUseCase } from './application/process-essay-check.use-case';
import { PurgeEssayChecksUseCase } from './application/purge-essay-checks.use-case';
import { RenderEssayCheckReportUseCase } from './application/render-essay-check-report.use-case';
import { SubmitEssayCheckUseCase } from './application/submit-essay-check.use-case';
import { EssayRules } from './domain/essay-rules';
import type { EssayCheckQueue } from './domain/ports/essay-check-queue.port';
import type { EssayCheckRateLimiter } from './domain/ports/essay-check-rate-limiter.port';
import type { EssayCheckRepository } from './domain/ports/essay-check-repository.port';
import type { EssayGrader } from './domain/ports/essay-grader.port';
import type { EssayReportRenderer } from './domain/ports/essay-report-renderer.port';
import type { EssayTextExtractor } from './domain/ports/essay-text-extractor.port';
import type { IndependenceChecker } from './domain/ports/independence-checker.port';
import { essayCheckSettingsFromConfig, type EssayCheckSettings } from './essay-check.config';
import {
    ESSAY_CHECK_QUEUE,
    ESSAY_CHECK_RATE_LIMITER,
    ESSAY_CHECK_REDIS,
    ESSAY_CHECK_REPOSITORY,
    ESSAY_CHECK_SETTINGS,
    ESSAY_GRADER,
    ESSAY_INDEPENDENCE_CHECKER,
    ESSAY_REPORT_RENDERER,
    ESSAY_TEXT_EXTRACTOR,
} from './essay-check.tokens';
import { ZipPdfEssayTextExtractor } from './infrastructure/extraction/essay-text-extractor';
import { LlmIndependenceChecker } from './infrastructure/independence/llm-independence-checker';
import {
    createEssayGradingModel,
    OpenRouterEssayGrader,
} from './infrastructure/openrouter/openrouter-essay-grader';
import { PdfkitEssayReportRenderer } from './infrastructure/pdf/pdfkit-essay-report-renderer';
import { SlonikEssayCheckRepository } from './infrastructure/persistence/slonik-essay-check.repository';
import { BullmqEssayCheckQueue } from './infrastructure/queue/bullmq-essay-check.queue';
import {
    ESSAY_CHECK_PROCESSING,
    ESSAY_CHECK_PURGING,
} from './infrastructure/queue/essay-check-queue.constants';
import { EssayCheckQueueModule } from './infrastructure/queue/essay-check-queue.module';
import { EssayCheckMaintenance } from './infrastructure/queue/essay-check-maintenance';
import { EssayCheckWorker } from './infrastructure/queue/essay-check.worker';
import { RedisEssayCheckRateLimiter } from './infrastructure/redis/redis-essay-check-rate-limiter';
import { EssayCheckController } from './interface/http/essay-check.controller';

@Injectable()
class EssayCheckRedisLifecycle implements OnApplicationShutdown {
    constructor(@Inject(ESSAY_CHECK_REDIS) private readonly client: Redis) {}

    async onApplicationShutdown(): Promise<void> {
        if (this.client.status === 'ready') await this.client.quit();
        else this.client.disconnect();
    }
}

const now = (): Date => new Date();

// Public routes (@Public): the global JwtAuthGuard lets them through.
@Module({
    imports: [PostgresModule, EssayCheckQueueModule],
    controllers: [EssayCheckController],
    providers: [
        {
            provide: ESSAY_CHECK_SETTINGS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): EssayCheckSettings =>
                essayCheckSettingsFromConfig(config),
        },
        {
            provide: ESSAY_CHECK_REPOSITORY,
            inject: [TransactionRunnerPort],
            useFactory: (transactions: TransactionRunnerPort): EssayCheckRepository =>
                new SlonikEssayCheckRepository(transactions),
        },
        { provide: ESSAY_CHECK_QUEUE, useClass: BullmqEssayCheckQueue },
        { provide: ESSAY_TEXT_EXTRACTOR, useClass: ZipPdfEssayTextExtractor },
        { provide: ESSAY_INDEPENDENCE_CHECKER, useClass: LlmIndependenceChecker },
        { provide: ESSAY_REPORT_RENDERER, useClass: PdfkitEssayReportRenderer },
        {
            provide: ESSAY_GRADER,
            inject: [ConfigService, ESSAY_CHECK_SETTINGS, PinoLogger],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: EssayCheckSettings,
                logger: PinoLogger,
            ): EssayGrader => {
                logger.setContext(OpenRouterEssayGrader.name);
                return new OpenRouterEssayGrader({
                    modelName: settings.modelName,
                    timeoutMs: settings.llmTimeoutMs,
                    logger: {
                        log: (message) => {
                            logger.info(message);
                        },
                    },
                    // Created on the first check: a missing key fails the check, not the startup.
                    createModel: () =>
                        createEssayGradingModel({
                            apiKey: config.get('OPENROUTER_API_KEY', { infer: true }),
                            baseURL: config.get('OPENROUTER_BASE_URL', { infer: true }),
                            modelName: settings.modelName,
                            timeoutMs: settings.llmTimeoutMs,
                        }),
                });
            },
        },
        {
            provide: ESSAY_CHECK_REDIS,
            inject: [ConfigService, PinoLogger],
            useFactory: (config: ConfigService<Env, true>, logger: PinoLogger): Redis => {
                logger.setContext('EssayCheckRedis');
                const client = new Redis({
                    host: config.get('REDIS_HOST', { infer: true }),
                    port: config.get('REDIS_PORT', { infer: true }),
                    password: config.get('REDIS_PASSWORD', { infer: true }),
                    db: config.get('REDIS_DB', { infer: true }),
                    lazyConnect: true,
                    commandTimeout: 1000,
                    maxRetriesPerRequest: 1,
                });
                client.on('error', (error: Error) => {
                    logger.error({ err: error }, 'Essay check Redis connection error');
                });
                return client;
            },
        },
        EssayCheckRedisLifecycle,
        {
            provide: ESSAY_CHECK_RATE_LIMITER,
            inject: [ESSAY_CHECK_REDIS, ESSAY_CHECK_SETTINGS, PinoLogger],
            useFactory: (
                redis: Redis,
                settings: EssayCheckSettings,
                logger: PinoLogger,
            ): EssayCheckRateLimiter =>
                new RedisEssayCheckRateLimiter(
                    redis,
                    { limit: settings.rateLimit, windowMinutes: settings.rateWindowMinutes },
                    logger,
                ),
        },
        {
            provide: SubmitEssayCheckUseCase,
            inject: [
                ESSAY_CHECK_REPOSITORY,
                ESSAY_CHECK_QUEUE,
                ESSAY_CHECK_RATE_LIMITER,
                ESSAY_TEXT_EXTRACTOR,
                ESSAY_CHECK_SETTINGS,
            ],
            useFactory: (
                repository: EssayCheckRepository,
                queue: EssayCheckQueue,
                rateLimiter: EssayCheckRateLimiter,
                extractor: EssayTextExtractor,
                settings: EssayCheckSettings,
            ): SubmitEssayCheckUseCase =>
                new SubmitEssayCheckUseCase({
                    repository,
                    queue,
                    rateLimiter,
                    extractor,
                    retentionDays: settings.retentionDays,
                    now,
                    generateId: randomUUID,
                }),
        },
        {
            provide: GetEssayCheckUseCase,
            inject: [ESSAY_CHECK_REPOSITORY, ESSAY_CHECK_SETTINGS],
            useFactory: (
                repository: EssayCheckRepository,
                settings: EssayCheckSettings,
            ): GetEssayCheckUseCase =>
                new GetEssayCheckUseCase({ repository, staleMinutes: settings.staleMinutes, now }),
        },
        {
            provide: RenderEssayCheckReportUseCase,
            inject: [ESSAY_CHECK_REPOSITORY, ESSAY_REPORT_RENDERER],
            useFactory: (
                repository: EssayCheckRepository,
                renderer: EssayReportRenderer,
            ): RenderEssayCheckReportUseCase =>
                new RenderEssayCheckReportUseCase({ repository, renderer, now }),
        },
        {
            provide: ProcessEssayCheckUseCase,
            inject: [
                ESSAY_CHECK_REPOSITORY,
                ESSAY_GRADER,
                ESSAY_INDEPENDENCE_CHECKER,
                ESSAY_CHECK_SETTINGS,
                PinoLogger,
            ],
            useFactory: (
                repository: EssayCheckRepository,
                grader: EssayGrader,
                independenceChecker: IndependenceChecker,
                settings: EssayCheckSettings,
                logger: PinoLogger,
            ): ProcessEssayCheckUseCase =>
                new ProcessEssayCheckUseCase({
                    repository,
                    grader,
                    independenceChecker,
                    rules: EssayRules.default,
                    staleMinutes: settings.staleMinutes,
                    logger,
                    now,
                }),
        },
        {
            provide: PurgeEssayChecksUseCase,
            inject: [ESSAY_CHECK_REPOSITORY, ESSAY_CHECK_SETTINGS],
            useFactory: (
                repository: EssayCheckRepository,
                settings: EssayCheckSettings,
            ): PurgeEssayChecksUseCase =>
                new PurgeEssayChecksUseCase({ repository, staleMinutes: settings.staleMinutes }),
        },
        { provide: ESSAY_CHECK_PROCESSING, useExisting: ProcessEssayCheckUseCase },
        { provide: ESSAY_CHECK_PURGING, useExisting: PurgeEssayChecksUseCase },
        EssayCheckMaintenance,
        EssayCheckWorker,
    ],
})
export class EssayCheckModule {}
