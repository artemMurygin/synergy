import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { RECRUITING_AGENT_CAPABILITY } from '../../shared/agent-capability';
import { configProfile } from '../../shared/config/config-profile';
import type { Env } from '../../shared/config/env.schema';
import { createChatModel } from '../../shared/llm';
import { ReadAttachedImagePort } from '../agent-files/contracts/read-attached-image.port';
import { AgentFilesModule } from '../agent-files/agent-files.module';
import { PostSystemMessagePort } from '../assistant/contracts/post-system-message.port';
import { SystemMessageQueueModule } from '../assistant/infrastructure/queue/system-message-queue.module';
import { SystemMessageQueue } from '../assistant/infrastructure/queue/system-message.queue';
import { AuthModule } from '../auth/auth.module';
import { CancelScreeningUseCase } from './application/cancel-screening.use-case';
import { ExplainEvaluationUseCase } from './application/explain-evaluation.use-case';
import { GetScreeningUseCase } from './application/get-screening.use-case';
import { InspectSheetUseCase } from './application/inspect-sheet.use-case';
import { PreviewSearchUseCase } from './application/preview-search.use-case';
import { RecruitingPermissionGuard } from './application/recruiting-permission-guard';
import { RunScreeningStepUseCase } from './application/run-screening-step.use-case';
import { SCREENING_BATCH_SIZE } from './application/screening-batch-size';
import { SCREENING_PLAN_LIMITS } from './application/screening-plan-limits';
import { StartScreeningUseCase } from './application/start-screening.use-case';
import { type ScreeningPlanLimits } from './domain/screening-plan';
import { ClockPort } from './domain/ports/clock.port';
import { HhAccessTokenPort } from './domain/ports/hh-access-token.port';
import { HhResumeSearchPort } from './domain/ports/hh-resume-search.port';
import { ImageReaderPort } from './domain/ports/image-reader.port';
import { RecruitingAccessPort } from './domain/ports/recruiting-access.port';
import { ResumeEvaluationRepositoryPort } from './domain/ports/resume-evaluation-repository.port';
import { ResumeEvaluatorPort } from './domain/ports/resume-evaluator.port';
import { ScreeningNotifierPort } from './domain/ports/screening-notifier.port';
import { ScreeningQueuePort } from './domain/ports/screening-queue.port';
import { ScreeningRepositoryPort } from './domain/ports/screening-repository.port';
import { UnitOfWorkPort } from './domain/ports/unit-of-work.port';
import { SpreadsheetPort } from './domain/ports/spreadsheet.port';
import { AgentFilesImageReader } from './infrastructure/agent-files-image-reader';
import { SystemMessageScreeningNotifier } from './infrastructure/assistant/system-message-screening-notifier';
import { AccessScopeRecruitingAccess } from './infrastructure/auth/access-scope-recruiting-access';
import { GoogleSheetsSpreadsheet } from './infrastructure/google/google-sheets-spreadsheet';
import { CodeHhAccessToken } from './infrastructure/hh/code-hh-access-token';
import { HttpHhClient } from './infrastructure/hh/http-hh-client';
import { HttpHhResumeSearch } from './infrastructure/hh/http-hh-resume-search';
import { LlmResumeEvaluator } from './infrastructure/llm/llm-resume-evaluator';
import { SlonikResumeEvaluationRepository } from './infrastructure/persistence/slonik-resume-evaluation.repository';
import { SlonikScreeningRepository } from './infrastructure/persistence/slonik-screening.repository';
import { SlonikUnitOfWork } from './infrastructure/persistence/slonik-unit-of-work';
import { BullmqScreeningQueue } from './infrastructure/queue/bullmq-screening.queue';
import {
    SCREENING_QUEUE_SETTINGS,
    type ScreeningQueueSettings,
} from './infrastructure/queue/screening-queue-settings';
import { SCREENING_QUEUE_NAME } from './infrastructure/queue/screening-queue.constants';
import { ScreeningRecoveryOnBoot } from './infrastructure/queue/screening-recovery.on-boot';
import { ScreeningStepProcessor } from './infrastructure/queue/screening-step.processor';
import { SystemClock } from './infrastructure/system-clock';
import { RecruitingAgentCapability } from './interface/agent/recruiting-agent.capability';
import { recruitingConfig } from './recruiting.config';
import { RECRUITING_SETTINGS } from './recruiting.tokens';

type Settings = ReturnType<typeof recruitingConfig.forProfile>;

/**
 * Подбор резюме hh.ru: специалист ассистента, use case'ы, адаптеры hh, Google, LLM и очередь.
 * Стартует без `HH_USER_AGENT`, ключа Google и токена hh: инструменты отвечают «не настроено».
 *
 * Итоговое сообщение в чат уходит в очередь системных сообщений: порт собран здесь из
 * `SystemMessageQueueModule`, а не из `AssistantModule` (он импортирует этот модуль, иначе цикл).
 */
@Module({
    imports: [
        PostgresModule,
        AuthModule,
        AgentFilesModule,
        SystemMessageQueueModule,
        BullModule.registerQueue({ name: SCREENING_QUEUE_NAME }),
    ],
    providers: [
        {
            provide: RECRUITING_SETTINGS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): Settings =>
                recruitingConfig.forProfile(configProfile(config)),
        },
        {
            provide: SCREENING_BATCH_SIZE,
            inject: [RECRUITING_SETTINGS],
            useFactory: (settings: Settings): number => settings.batchSize,
        },
        {
            provide: SCREENING_PLAN_LIMITS,
            inject: [RECRUITING_SETTINGS],
            useFactory: (settings: Settings): ScreeningPlanLimits => ({
                targetMax: settings.targetMax,
                maxViewedCap: settings.maxViewedCap,
                defaultViewedPerTarget: settings.defaultViewedPerTarget,
            }),
        },
        {
            provide: SCREENING_QUEUE_SETTINGS,
            inject: [RECRUITING_SETTINGS],
            useFactory: (settings: Settings): ScreeningQueueSettings => ({
                stepAttempts: settings.stepAttempts,
                stepBackoffMs: settings.stepBackoffMs,
            }),
        },
        { provide: ClockPort, useClass: SystemClock },
        { provide: HhAccessTokenPort, useClass: CodeHhAccessToken },
        { provide: RecruitingAccessPort, useClass: AccessScopeRecruitingAccess },
        { provide: ScreeningRepositoryPort, useClass: SlonikScreeningRepository },
        { provide: ResumeEvaluationRepositoryPort, useClass: SlonikResumeEvaluationRepository },
        { provide: UnitOfWorkPort, useClass: SlonikUnitOfWork },
        { provide: ScreeningQueuePort, useClass: BullmqScreeningQueue },
        { provide: PostSystemMessagePort, useClass: SystemMessageQueue },
        { provide: ScreeningNotifierPort, useClass: SystemMessageScreeningNotifier },
        {
            provide: HhResumeSearchPort,
            inject: [ConfigService, RECRUITING_SETTINGS, HhAccessTokenPort, PinoLogger],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: Settings,
                token: HhAccessTokenPort,
                logger: PinoLogger,
            ): HhResumeSearchPort =>
                new HttpHhResumeSearch(
                    new HttpHhClient({
                        baseUrl: settings.hhBaseUrl,
                        // Необязательная переменная: без неё поиск отвечает «не настроено».
                        userAgent: config.get<string | undefined>('HH_USER_AGENT') ?? '',
                        getAccessToken: () => token.getAccessToken(),
                        maxRetries: settings.hhRetries,
                        retryDelayMs: settings.hhRetryDelayMs,
                        logger: {
                            warn: (fields, message): void => {
                                logger.warn(fields, message);
                            },
                        },
                    }),
                ),
        },
        {
            provide: SpreadsheetPort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): SpreadsheetPort =>
                new GoogleSheetsSpreadsheet({
                    serviceAccountJson: config.get('GOOGLE_SERVICE_ACCOUNT_JSON', { infer: true }),
                }),
        },
        {
            // Модель создаётся при первой оценке: без ключа LLM модуль всё равно стартует.
            provide: ResumeEvaluatorPort,
            inject: [ConfigService, RECRUITING_SETTINGS],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: Settings,
            ): ResumeEvaluatorPort =>
                new LlmResumeEvaluator({
                    createModel: () => createChatModel(config, settings.evaluatorModel),
                }),
        },
        {
            provide: ImageReaderPort,
            inject: [ReadAttachedImagePort],
            useFactory: (images: ReadAttachedImagePort): ImageReaderPort =>
                new AgentFilesImageReader(images),
        },
        RecruitingPermissionGuard,
        InspectSheetUseCase,
        PreviewSearchUseCase,
        StartScreeningUseCase,
        GetScreeningUseCase,
        CancelScreeningUseCase,
        ExplainEvaluationUseCase,
        RunScreeningStepUseCase,
        ScreeningStepProcessor,
        ScreeningRecoveryOnBoot,
        {
            provide: RECRUITING_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                RECRUITING_SETTINGS,
                InspectSheetUseCase,
                PreviewSearchUseCase,
                ImageReaderPort,
                StartScreeningUseCase,
                GetScreeningUseCase,
                CancelScreeningUseCase,
                ExplainEvaluationUseCase,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: Settings,
                inspectSheet: InspectSheetUseCase,
                previewSearch: PreviewSearchUseCase,
                imageReader: ImageReaderPort,
                startScreening: StartScreeningUseCase,
                getScreening: GetScreeningUseCase,
                cancelScreening: CancelScreeningUseCase,
                explainEvaluation: ExplainEvaluationUseCase,
            ): RecruitingAgentCapability =>
                new RecruitingAgentCapability(
                    {
                        inspectSheet,
                        previewSearch,
                        imageReader,
                        startScreening,
                        getScreening,
                        cancelScreening,
                        explainEvaluation,
                        responseMaxChars: settings.toolResponseMaxChars,
                    },
                    createChatModel(config, settings.specialistModel),
                ),
        },
    ],
    exports: [RECRUITING_AGENT_CAPABILITY],
})
export class RecruitingModule {}
