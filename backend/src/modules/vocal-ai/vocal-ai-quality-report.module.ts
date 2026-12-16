import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { PostgresModule } from '../../database/postgres/postgres.module';
import type { Env } from '../../shared/config/env.schema';
import { TelegramModule } from '../telegram/telegram.module';
import { QualityReportSettingsPort } from './application/quality-report/quality-report-settings.port';
import { DeleteQualityReportsUseCase } from './application/quality-report/delete-quality-reports.use-case';
import { RunQualityReportUseCase } from './application/quality-report/run-quality-report.use-case';
import { SendTestQualityReportUseCase } from './application/quality-report/send-test-quality-report.use-case';
import { SendDailyQualityReportUseCase } from './application/quality-report/send-daily-quality-report.use-case';
import { BuildPersonalReportUseCase } from './application/personal-report/build-personal-report.use-case';
import { DeletePersonalReportsUseCase } from './application/personal-report/delete-personal-reports.use-case';
import { DeliverPersonalReportUseCase } from './application/personal-report/deliver-personal-report.use-case';
import { ListPersonalReportRecipientsUseCase } from './application/personal-report/list-personal-report-recipients.use-case';
import { MistakePhrasingPort } from './application/personal-report/mistake-phrasing.port';
import { PersonalReportSettingsPort } from './application/personal-report/personal-report-settings.port';
import { RunPersonalReportsUseCase } from './application/personal-report/run-personal-reports.use-case';
import { SendTestPersonalReportUseCase } from './application/personal-report/send-test-personal-report.use-case';
import { CALL_ANALYTICS_QUERY_PORT } from './domain/ports/call-analytics-query.port';
import { EmployeeMistakesQueryPort } from './domain/ports/employee-mistakes-query.port';
import { EmployeeScoreQueryPort } from './domain/ports/employee-score-query.port';
import { ORG_STRUCTURE_PORT } from './domain/ports/org-structure.port';
import { PersonalReportRepositoryPort } from './domain/ports/personal-report-repository.port';
import { PersonalReportSettings } from './infrastructure/config/personal-report-settings';
import { VocalAiSettings } from './infrastructure/config/vocal-ai-settings';
import {
    createMistakePhrasingModel,
    OpenRouterMistakePhrasing,
} from './infrastructure/llm/openrouter-mistake-phrasing';
import { AuthOrgStructureAdapter } from './infrastructure/org-structure/auth-org-structure.adapter';
import { SlonikCallAnalyticsRepository } from './infrastructure/persistence/analytics/slonik-call-analytics.repository';
import { EmployeeMistakesQuery } from './infrastructure/persistence/personal-report/employee-mistakes.query';
import { EmployeeScoreQuery } from './infrastructure/persistence/personal-report/employee-score.query';
import { PersonalReportRepository } from './infrastructure/persistence/personal-report/personal-report.repository';
import { VocalAiPersonalReportScheduler } from './infrastructure/queue/vocal-ai-personal-report-scheduler';
import { PersonalReportAdminController } from './interface/http/personal-report-admin.controller';
import { VocalAiPersonalReportProcessor } from './interface/queue/vocal-ai-personal-report.processor';
import { ClockPort } from './domain/ports/clock.port';
import { DailyQualityReportRepositoryPort } from './domain/ports/daily-quality-report-repository.port';
import { QualityScoreQueryPort } from './domain/ports/quality-score-query.port';
import { QualityReportSettings } from './infrastructure/config/quality-report-settings';
import { DailyQualityReportRepository } from './infrastructure/persistence/quality-report/daily-quality-report.repository';
import { QualityScoreQuery } from './infrastructure/persistence/quality-report/quality-score.query';
import { QUEUE_NAMES } from './infrastructure/queue/queue.constants';
import { VocalAiQualityReportScheduler } from './infrastructure/queue/vocal-ai-quality-report-scheduler';
import { SystemClock } from './infrastructure/system-clock';
import { QualityReportAdminController } from './interface/http/quality-report-admin.controller';
import { VocalAiQualityReportProcessor } from './interface/queue/vocal-ai-quality-report.processor';

/**
 * Ежедневный отчёт качества звонков Vocal AI в Telegram. Отдельный модуль: `VocalAiModule`
 * не импортирует `TelegramModule`, иначе цикл `telegram -> assistant -> vocal-ai`.
 */
@Module({
    imports: [
        PostgresModule,
        TelegramModule,
        // Оргструктура личного отчёта (AuthOrgStructureAdapter); AuthModule зависит только от PostgresModule.
        AuthModule,
        // Повторы и backoff задаются шаблоном job в планировщике.
        BullModule.registerQueue({ name: QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT }),
        BullModule.registerQueue({ name: QUEUE_NAMES.VOCAL_AI_PERSONAL_REPORT }),
    ],
    controllers: [QualityReportAdminController, PersonalReportAdminController],
    providers: [
        {
            provide: QualityReportSettings,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): QualityReportSettings =>
                QualityReportSettings.fromConfig(config),
        },
        { provide: QualityReportSettingsPort, useExisting: QualityReportSettings },
        { provide: DailyQualityReportRepositoryPort, useClass: DailyQualityReportRepository },
        { provide: QualityScoreQueryPort, useClass: QualityScoreQuery },
        { provide: ClockPort, useClass: SystemClock },
        SendDailyQualityReportUseCase,
        SendTestQualityReportUseCase,
        RunQualityReportUseCase,
        DeleteQualityReportsUseCase,
        VocalAiQualityReportScheduler,
        VocalAiQualityReportProcessor,
        // Личный отчёт руководителю отдела.
        {
            provide: PersonalReportSettings,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): PersonalReportSettings =>
                PersonalReportSettings.fromConfig(config),
        },
        { provide: PersonalReportSettingsPort, useExisting: PersonalReportSettings },
        {
            provide: VocalAiSettings,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): VocalAiSettings =>
                VocalAiSettings.fromConfig(config),
        },
        { provide: CALL_ANALYTICS_QUERY_PORT, useClass: SlonikCallAnalyticsRepository },
        { provide: ORG_STRUCTURE_PORT, useClass: AuthOrgStructureAdapter },
        { provide: EmployeeScoreQueryPort, useClass: EmployeeScoreQuery },
        { provide: EmployeeMistakesQueryPort, useClass: EmployeeMistakesQuery },
        { provide: PersonalReportRepositoryPort, useClass: PersonalReportRepository },
        {
            provide: MistakePhrasingPort,
            inject: [ConfigService, PersonalReportSettings],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: PersonalReportSettings,
            ): MistakePhrasingPort => {
                const apiKey: string | undefined = config.get('OPENROUTER_API_KEY', {
                    infer: true,
                });
                return new OpenRouterMistakePhrasing({
                    enabled: settings.llm.enabled,
                    hasApiKey: apiKey !== undefined && apiKey !== '',
                    timeoutMs: settings.llm.timeoutMs,
                    createModel: () =>
                        createMistakePhrasingModel({
                            apiKey: apiKey ?? '',
                            baseURL: config.get('OPENROUTER_BASE_URL', { infer: true }),
                            modelName: settings.llm.model,
                            timeoutMs: settings.llm.timeoutMs,
                        }),
                });
            },
        },
        BuildPersonalReportUseCase,
        DeliverPersonalReportUseCase,
        RunPersonalReportsUseCase,
        SendTestPersonalReportUseCase,
        ListPersonalReportRecipientsUseCase,
        DeletePersonalReportsUseCase,
        VocalAiPersonalReportScheduler,
        VocalAiPersonalReportProcessor,
    ],
})
export class VocalAiQualityReportModule {}
