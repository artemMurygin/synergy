import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RequestContextMiddleware } from './shared/context/request-context.middleware';
import { HttpExceptionFilter } from './shared/http/http-exception.filter';
import { AppConfigModule } from './shared/config/app-config.module';
import { AppLoggerModule } from './shared/logger/app-logger.module';
import { MetricsModule } from './shared/metrics/metrics.module';
import { HealthModule } from './shared/health/health.module';
import { OutboxModule } from './shared/outbox/outbox.module';
import { QueueRootModule } from './shared/queue/queue-root.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuditAgentModule } from './modules/audit-agent/audit-agent.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AssistantModule } from './modules/assistant/assistant.module';
import { PricePolicyRagModule } from './modules/price-policy-rag/price-policy-rag.module';
import { CatalogEditorModule } from './modules/catalog-editor/catalog-editor.module';
import { PortalModule } from './modules/portal/portal.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { FilesModule } from './modules/files/files.module';
import { TelegramModule } from './modules/telegram/telegram.module';
import { MeetingChatModule } from './modules/transcription/meeting/meeting-chat.module';
import { EssayCheckModule } from './modules/essay-check/essay-check.module';
import { RecruitingModule } from './modules/recruiting/recruiting.module';
import { SiteMonitorModule } from './modules/site-monitor/site-monitor.module';
import { VocalAiQualityReportModule } from './modules/vocal-ai/vocal-ai-quality-report.module';
import { ManiacCardsModule } from './modules/maniac-cards/maniac-cards.module';

@Module({
    imports: [
        AppConfigModule,
        AppLoggerModule,
        MetricsModule,
        HealthModule,
        OutboxModule,
        QueueRootModule,
        AuthModule,
        AuditAgentModule,
        PricePolicyRagModule,
        CatalogEditorModule,
        AssistantModule,
        TasksModule,
        PortalModule,
        FilesModule,
        NotificationsModule,
        TelegramModule,
        MeetingChatModule,
        EssayCheckModule,
        SiteMonitorModule,
        RecruitingModule,
        VocalAiQualityReportModule,
        ManiacCardsModule,
    ],
    providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(RequestContextMiddleware)
            .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
    }
}
