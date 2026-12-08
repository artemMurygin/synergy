import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { VOCAL_AI_AGENT_CAPABILITY } from '../../shared/agent-capability';
import type { Env } from '../../shared/config/env.schema';
import { VocalAiSettings } from './infrastructure/config/vocal-ai-settings';
import type { ChatModelSetting } from '../../shared/llm';
import { createChatModel } from '../../shared/llm';
import {
    BACKFILL_FROM_AT,
    BACKFILL_PAGE_WINDOW_MS,
    BackfillProjectCallsUseCase,
} from './application/use-cases/backfill-project-calls.use-case';
import { AggregateCallsUseCase } from './application/analytics/aggregate-calls.use-case';
import { GetCallSectionsUseCase } from './application/analytics/get-call-sections.use-case';
import { LookupReferenceUseCase } from './application/analytics/lookup-reference.use-case';
import { SearchCallsUseCase } from './application/analytics/search-calls.use-case';
import { FetchCallDetailUseCase } from './application/use-cases/fetch-call-detail.use-case';
import {
    SyncProjectCallsUseCase,
    VOCAL_AI_DETAIL_SWEEP_BATCH,
} from './application/use-cases/sync-project-calls.use-case';
import { SyncReferenceDataUseCase } from './application/use-cases/sync-reference-data.use-case';
import {
    CALL_ANALYTICS_QUERY_PORT,
    type CallAnalyticsQueryPort,
} from './domain/ports/call-analytics-query.port';
import { ClockPort } from './domain/ports/clock.port';
import { SystemClock } from './infrastructure/system-clock';
import { ORG_STRUCTURE_PORT, type OrgStructurePort } from './domain/ports/org-structure.port';
import { CallDetailQueuePort } from './domain/ports/call-detail-queue.port';
import { CallRepositoryPort } from './domain/ports/call-repository.port';
import { CallTranscriptRepositoryPort } from './domain/ports/call-transcript-repository.port';
import { ReferenceRepositoryPort } from './domain/ports/reference-repository.port';
import { SyncCursorRepositoryPort } from './domain/ports/sync-cursor-repository.port';
import { VocalAiGatewayPort } from './domain/ports/vocal-ai-gateway.port';
import type {
    VocalAiHttpClient,
    VocalAiHttpRequest,
} from './infrastructure/vocal-ai/vocal-ai-gateway.adapter';
import { VocalAiGateway } from './infrastructure/vocal-ai/vocal-ai-gateway.adapter';
import { QUEUE_NAMES } from './infrastructure/queue/queue.constants';
import { BullMqCallDetailQueue } from './infrastructure/queue/bullmq-call-detail-queue';
import { VocalAiReferenceScheduler } from './infrastructure/queue/vocal-ai-reference-scheduler';
import { VocalAiSyncScheduler } from './infrastructure/queue/vocal-ai-sync-scheduler';
import { AuthOrgStructureAdapter } from './infrastructure/org-structure/auth-org-structure.adapter';
import { SlonikCallAnalyticsRepository } from './infrastructure/persistence/analytics/slonik-call-analytics.repository';
import { CallRepository } from './infrastructure/persistence/slonik-call.repository';
import { CallTranscriptRepository } from './infrastructure/persistence/slonik-call-transcript.repository';
import { ReferenceRepository } from './infrastructure/persistence/slonik-reference.repository';
import { SyncCursorRepository } from './infrastructure/persistence/slonik-sync-cursor.repository';
import { VocalAiAgentCapability } from './interface/agent/vocal-ai-agent.capability';
import { VocalAiCallDetailProcessor } from './interface/queue/vocal-ai-call-detail.processor';
import { VocalAiReferenceProcessor } from './interface/queue/vocal-ai-reference.processor';
import { VocalAiSyncProcessor } from './interface/queue/vocal-ai-sync.processor';

const BACKFILL_PAGE_WINDOW_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

const VOCAL_AI_AGENT_MODEL: ChatModelSetting = {
    name: 'anthropic/claude-sonnet-5.5',
    provider: 'openrouter',
    reasoningEffort: 'medium',
    promptCache: true,
};

/** Sends VocalAI HTTP requests with the global `fetch`; the gateway adapter owns retry and auth. */
function createVocalAiHttpClient(baseUrl: string): VocalAiHttpClient {
    return {
        async send(request: VocalAiHttpRequest) {
            const url = new URL(request.path, baseUrl);
            for (const [key, value] of Object.entries(request.query ?? {})) {
                url.searchParams.set(key, value);
            }
            const response = await fetch(url, {
                method: request.method,
                headers: {
                    'Content-Type': 'application/json',
                    ...(request.accessToken === undefined
                        ? {}
                        : { Authorization: `Bearer ${request.accessToken}` }),
                },
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
            });
            const body: unknown = await response.json().catch(() => null);
            return { status: response.status, body };
        },
    };
}

@Module({
    imports: [
        PostgresModule,
        AuthModule,
        BullModule.registerQueueAsync({
            name: QUEUE_NAMES.VOCAL_AI_SYNC,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>) => {
                const settings = VocalAiSettings.fromConfig(config);
                return {
                    defaultJobOptions: {
                        attempts: settings.syncAttempts,
                        backoff: { type: 'exponential', delay: settings.syncBackoffMs },
                    },
                };
            },
        }),
        // Retry/backoff of detail jobs are set per job by BullMqCallDetailQueue; the rate limit is on the worker.
        BullModule.registerQueue({ name: QUEUE_NAMES.VOCAL_AI_CALL_DETAIL }),
        BullModule.registerQueue({ name: QUEUE_NAMES.VOCAL_AI_REFERENCE }),
    ],
    providers: [
        { provide: CallRepositoryPort, useClass: CallRepository },
        { provide: CallTranscriptRepositoryPort, useClass: CallTranscriptRepository },
        { provide: SyncCursorRepositoryPort, useClass: SyncCursorRepository },
        { provide: ReferenceRepositoryPort, useClass: ReferenceRepository },
        { provide: CallDetailQueuePort, useClass: BullMqCallDetailQueue },
        {
            provide: VocalAiSettings,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): VocalAiSettings =>
                VocalAiSettings.fromConfig(config),
        },
        {
            provide: VocalAiGatewayPort,
            inject: [VocalAiSettings],
            useFactory: (settings: VocalAiSettings): VocalAiGatewayPort =>
                new VocalAiGateway(createVocalAiHttpClient(settings.baseUrl), {
                    baseUrl: settings.baseUrl,
                    synergyLogin: settings.synergyLogin,
                    synergyPassword: settings.synergyPassword,
                    maxAttempts: settings.syncAttempts,
                    backoffMs: settings.syncBackoffMs,
                }),
        },
        {
            provide: VOCAL_AI_DETAIL_SWEEP_BATCH,
            inject: [VocalAiSettings],
            useFactory: ({ detailSweepBatch }: VocalAiSettings): number => detailSweepBatch,
        },
        {
            provide: BACKFILL_PAGE_WINDOW_MS,
            useValue: BACKFILL_PAGE_WINDOW_DAYS * DAY_MS,
        },
        {
            provide: BACKFILL_FROM_AT,
            inject: [VocalAiSettings],
            useFactory: ({ backfillFromDate }: VocalAiSettings): Date =>
                backfillFromDate === null ? new Date(0) : new Date(backfillFromDate),
        },
        BackfillProjectCallsUseCase,
        SyncReferenceDataUseCase,
        FetchCallDetailUseCase,
        SyncProjectCallsUseCase,
        VocalAiSyncScheduler,
        VocalAiSyncProcessor,
        VocalAiCallDetailProcessor,
        VocalAiReferenceScheduler,
        VocalAiReferenceProcessor,
        { provide: CALL_ANALYTICS_QUERY_PORT, useClass: SlonikCallAnalyticsRepository },
        { provide: ORG_STRUCTURE_PORT, useClass: AuthOrgStructureAdapter },
        { provide: ClockPort, useClass: SystemClock },
        {
            provide: VOCAL_AI_AGENT_CAPABILITY,
            inject: [
                ConfigService,
                VocalAiSettings,
                CALL_ANALYTICS_QUERY_PORT,
                ORG_STRUCTURE_PORT,
                ClockPort,
            ],
            useFactory: (
                config: ConfigService<Env, true>,
                settings: VocalAiSettings,
                query: CallAnalyticsQueryPort,
                org: OrgStructurePort,
                clock: ClockPort,
            ): VocalAiAgentCapability =>
                new VocalAiAgentCapability(
                    {
                        lookupReference: new LookupReferenceUseCase(query, org),
                        aggregateCalls: new AggregateCallsUseCase(query, org),
                        searchCalls: new SearchCallsUseCase(query, org),
                        getCallSections: new GetCallSectionsUseCase(query),
                        responseMaxChars: settings.toolResponseMaxChars,
                        webBaseUrl: settings.baseUrl,
                        clock,
                    },
                    createChatModel(config, VOCAL_AI_AGENT_MODEL),
                ),
        },
    ],
    exports: [VOCAL_AI_AGENT_CAPABILITY],
})
export class VocalAiModule {}
