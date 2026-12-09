import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it } from 'vitest';
import { TransactionRunnerPort } from '../../../database/postgres/transaction-runner.port';
import { RECRUITING_AGENT_CAPABILITY } from '../../../shared/agent-capability';
import { AssistantModule } from '../../assistant/assistant.module';
import { PostSystemMessagePort } from '../../assistant/contracts/post-system-message.port';
import { ReadAttachedImagePort } from '../../agent-files/contracts/read-attached-image.port';
import { ACCESS_SCOPE_RESOLVER } from '../../auth/auth.tokens';
import { RecruitingPermissionGuard } from '../application/recruiting-permission-guard';
import { StartScreeningUseCase } from '../application/start-screening.use-case';
import { HhAccessTokenPort } from '../domain/ports/hh-access-token.port';
import { SpreadsheetPort } from '../domain/ports/spreadsheet.port';
import { SCREENING_QUEUE_NAME } from '../infrastructure/queue/screening-queue.constants';
import { RecruitingAgentCapability } from '../interface/agent/recruiting-agent.capability';
import { HH_TEST_ACCESS_TOKEN } from '../infrastructure/hh/hh-test-token';
import { GOOGLE_TEST_SERVICE_ACCOUNT_EMAIL } from '../infrastructure/test-credentials';
import { RecruitingModule } from '../recruiting.module';

type ModuleClass = new (...args: never[]) => unknown;

const importsOf = (module: unknown): ModuleClass[] =>
    (
        (Reflect.getMetadata(MODULE_METADATA.IMPORTS, module as object) as unknown[] | undefined) ??
        []
    ).filter((m): m is ModuleClass => typeof m === 'function');

function reachable(root: ModuleClass): Set<ModuleClass> {
    const seen = new Set<ModuleClass>();
    const visit = (module: ModuleClass): void => {
        for (const next of importsOf(module)) {
            if (!seen.has(next)) {
                seen.add(next);
                visit(next);
            }
        }
    };
    visit(root);
    return seen;
}

describe('RecruitingModule', () => {
    it('does not lead back to AssistantModule, so the assistant can import it', () => {
        expect(
            reachable(RecruitingModule as unknown as ModuleClass).has(AssistantModule as never),
        ).toBe(false);
    });

    it('exports the capability', () => {
        const exported = Reflect.getMetadata(
            MODULE_METADATA.EXPORTS,
            RecruitingModule,
        ) as unknown[];
        expect(exported).toContain(RECRUITING_AGENT_CAPABILITY);
    });

    it('builds with the hardcoded test credentials', async () => {
        const providers = Reflect.getMetadata(
            MODULE_METADATA.PROVIDERS,
            RecruitingModule,
        ) as unknown[];
        const queueStub = { add: () => Promise.resolve() };
        const moduleRef = await Test.createTestingModule({
            providers: [
                ...(providers as never[]),
                { provide: TransactionRunnerPort, useValue: {} },
                {
                    provide: ACCESS_SCOPE_RESOLVER,
                    useValue: { effective: () => ({ permissions: [] }) },
                },
                { provide: getQueueToken(SCREENING_QUEUE_NAME), useValue: queueStub },
                { provide: PostSystemMessagePort, useValue: { request: () => Promise.resolve() } },
                { provide: ReadAttachedImagePort, useValue: { read: () => Promise.resolve('') } },
                {
                    provide: PinoLogger,
                    useValue: {
                        setContext: () => undefined,
                        warn: () => undefined,
                        error: () => undefined,
                    },
                },
                {
                    provide: ConfigService,
                    useValue: {
                        get: (key: string): unknown =>
                            key === 'OPENROUTER_API_KEY' ? 'test-key' : undefined,
                    },
                },
            ],
        }).compile();

        const capability = moduleRef.get<RecruitingAgentCapability>(RECRUITING_AGENT_CAPABILITY);
        expect(capability).toBeInstanceOf(RecruitingAgentCapability);
        expect(capability.name).toBe('recruiting');
        expect(moduleRef.get(StartScreeningUseCase)).toBeInstanceOf(StartScreeningUseCase);
        expect(moduleRef.get(HhAccessTokenPort).getAccessToken()).toBe(
            HH_TEST_ACCESS_TOKEN === '' ? null : HH_TEST_ACCESS_TOKEN,
        );
        expect(moduleRef.get(SpreadsheetPort).serviceAccountEmail()).toBe(
            GOOGLE_TEST_SERVICE_ACCOUNT_EMAIL,
        );
        expect(moduleRef.get(RecruitingPermissionGuard)).toBeInstanceOf(RecruitingPermissionGuard);
    });
});
