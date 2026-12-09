import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PostgresModule } from '../../database/postgres/postgres.module';
import type { Env } from '../../shared/config/env.schema';
import { TelegramModule } from '../telegram/telegram.module';
import { QualityReportSettingsPort } from './application/quality-report/quality-report-settings.port';
import { DeleteQualityReportsUseCase } from './application/quality-report/delete-quality-reports.use-case';
import { RunQualityReportUseCase } from './application/quality-report/run-quality-report.use-case';
import { SendTestQualityReportUseCase } from './application/quality-report/send-test-quality-report.use-case';
import { SendDailyQualityReportUseCase } from './application/quality-report/send-daily-quality-report.use-case';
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
        // Повторы и backoff задаются шаблоном job в планировщике.
        BullModule.registerQueue({ name: QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT }),
    ],
    controllers: [QualityReportAdminController],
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
    ],
})
export class VocalAiQualityReportModule {}
