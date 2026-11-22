import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { PostgresModule } from '../../database/postgres/postgres.module';
import { VOCAL_AI_AGENT_CAPABILITY } from '../../shared/agent-capability';
import type { Env } from '../../shared/config/env.schema';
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
import { GetCallDetailUseCase } from './application/use-cases/get-call-detail.use-case';
import { GetCallStatsUseCase } from './application/use-cases/get-call-stats.use-case';
import { GetCallTranscriptUseCase } from './application/use-cases/get-call-transcript.use-case';
import { ListCallsUseCase } from './application/use-cases/list-calls.use-case';
import {
    SyncProjectCallsUseCase,
    VOCAL_AI_DETAIL_SWEEP_BATCH,
} from './application/use-cases/sync-project-calls.use-case';
import { SyncReferenceDataUseCase } from './application/use-cases/sync-reference-data.use-case';
import {
    CALL_ANALYTICS_QUERY_PORT,
    type CallAnalyticsQueryPort,
} from './domain/ports/call-analytics-query.port';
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
import {
    SlonikCallAnalyticsRepository,
    VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS,
} from './infrastructure/persistence/analytics/slonik-call-analytics.repository';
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
    name: 'anthropic/claude-haiku-5.5',
    provider: 'openrouter',
    reasoningEffort: 'low',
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
            useFactory: (config: ConfigService<Env, true>) => ({
                defaultJobOptions: {
                    attempts: config.get('VOCAL_AI_SYNC_ATTEMPTS', { infer: true }),
                    backoff: {
                        type: 'exponential',
                        delay: config.get('VOCAL_AI_SYNC_BACKOFF_MS', { infer: true }),
                    },
                },
            }),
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
            provide: VOCAL_AI_DETAIL_SWEEP_BATCH,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): number =>
                config.get('VOCAL_AI_DETAIL_SWEEP_BATCH', { infer: true }),
        },
        {
            provide: VocalAiGatewayPort,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): VocalAiGatewayPort => {
                const baseUrl = config.get('VOCAL_AI_BASE_URL', { infer: true });
                const synergyLogin: string | undefined = config.get('VOCAL_AI_SYNERGY_LOGIN', {
                    infer: true,
                });
                const synergyPassword: string | undefined = config.get(
                    'VOCAL_AI_SYNERGY_PASSWORD',
                    { infer: true },
                );
                return new VocalAiGateway(createVocalAiHttpClient(baseUrl), {
                    baseUrl,
                    synergyLogin: synergyLogin ?? '',
                    synergyPassword: synergyPassword ?? '',
                    maxAttempts: config.get('VOCAL_AI_SYNC_ATTEMPTS', { infer: true }),
                    backoffMs: config.get('VOCAL_AI_SYNC_BACKOFF_MS', { infer: true }),
                });
            },
        },
        {
            provide: BACKFILL_PAGE_WINDOW_MS,
            useValue: BACKFILL_PAGE_WINDOW_DAYS * DAY_MS,
        },
        {
            provide: BACKFILL_FROM_AT,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): Date => {
                const backfillFromDate = config.get('VOCAL_AI_BACKFILL_FROM_DATE', {
                    infer: true,
                });
                return backfillFromDate === undefined ? new Date(0) : new Date(backfillFromDate);
            },
        },
        BackfillProjectCallsUseCase,
        SyncReferenceDataUseCase,
        FetchCallDetailUseCase,
        SyncProjectCallsUseCase,
        ListCallsUseCase,
        GetCallDetailUseCase,
        GetCallTranscriptUseCase,
        GetCallStatsUseCase,
        VocalAiSyncScheduler,
        VocalAiSyncProcessor,
        VocalAiCallDetailProcessor,
        VocalAiReferenceScheduler,
        VocalAiReferenceProcessor,
        {
            provide: VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS,
            inject: [ConfigService],
            useFactory: (config: ConfigService<Env, true>): number =>
                config.get('VOCAL_AI_ANALYTICS_STATEMENT_TIMEOUT_MS', { infer: true }),
        },
        { provide: CALL_ANALYTICS_QUERY_PORT, useClass: SlonikCallAnalyticsRepository },
        { provide: ORG_STRUCTURE_PORT, useClass: AuthOrgStructureAdapter },
        {
            provide: VOCAL_AI_AGENT_CAPABILITY,
            inject: [ConfigService, CALL_ANALYTICS_QUERY_PORT, ORG_STRUCTURE_PORT],
            useFactory: (
                config: ConfigService<Env, true>,
                query: CallAnalyticsQueryPort,
                org: OrgStructurePort,
            ): VocalAiAgentCapability =>
                new VocalAiAgentCapability(
                    {
                        lookupReference: new LookupReferenceUseCase(query, org),
                        aggregateCalls: new AggregateCallsUseCase(query, org),
                        searchCalls: new SearchCallsUseCase(query, org),
                        getCallSections: new GetCallSectionsUseCase(query),
                        responseMaxChars: config.get('VOCAL_AI_TOOL_RESPONSE_MAX_CHARS', {
                            infer: true,
                        }),
                    },
                    createChatModel(config, VOCAL_AI_AGENT_MODEL),
                ),
        },
    ],
    exports: [VOCAL_AI_AGENT_CAPABILITY],
})
export class VocalAiModule {}
