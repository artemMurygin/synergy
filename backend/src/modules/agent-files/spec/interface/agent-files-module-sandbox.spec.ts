import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunContext, FILES_AGENT_CAPABILITY } from '../../../../shared/agent-capability';
import { FindOwnedFilesUseCase } from '../../../files/application/find-owned-files.use-case';
import { OpenFileForProcessingUseCase } from '../../../files/application/open-file-for-processing.use-case';
import { StoreGeneratedFileUseCase } from '../../../files/application/store-generated-file.use-case';
import { FilesModule } from '../../../files/files.module';
import { AgentFilesModule, SANDBOX_CAPABILITIES } from '../../agent-files.module';
import { ExecutionSlots } from '../../domain/execution-slots';
import type { SandboxCapabilities } from '../../infrastructure/sandbox-probe';
import { RecalcRegistries } from '../../application/recalc-registries';
import { FilesAgentCapability } from '../../interface/agent/files-agent.capability';
import { resolveToolAvailability } from '../../interface/agent/tool-availability';

const createAgent = vi.hoisted(() => vi.fn());
vi.mock('langchain', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    createAgent,
}));

@Global()
@Module({
    providers: [
        {
            provide: PinoLogger,
            useFactory: () => new PinoLogger({ pinoHttp: { level: 'silent' } }),
        },
    ],
    exports: [PinoLogger],
})
class LoggerStub {}

@Module({
    providers: [
        { provide: FindOwnedFilesUseCase, useValue: {} },
        { provide: OpenFileForProcessingUseCase, useValue: {} },
        { provide: StoreGeneratedFileUseCase, useValue: {} },
    ],
    exports: [FindOwnedFilesUseCase, OpenFileForProcessingUseCase, StoreGeneratedFileUseCase],
})
class FilesModuleStub {}

const original = { ...process.env };
const ALL: SandboxCapabilities = {
    strictAvailable: true,
    officeAvailable: true,
    pythonAvailable: true,
    nodeAvailable: true,
    softLimiter: 'prlimit',
    procMountAvailable: true,
    pythonPath: '/usr/bin/python3',
};

async function toolsAndPrompt(
    nodeEnv: 'production' | 'development',
    caps: SandboxCapabilities,
): Promise<{ tools: string[]; prompt: string; moduleRef: TestingModule }> {
    const moduleRef = await compile(nodeEnv, caps);
    const capability = moduleRef.get<FilesAgentCapability>(FILES_AGENT_CAPABILITY);
    capability.buildAgent(AgentRunContext.create({ userId: 'u', threadId: 't' }));
    const args = createAgent.mock.calls.at(-1)?.[0] as {
        tools: { name: string }[];
        systemPrompt: string;
    };
    return { tools: args.tools.map((t) => t.name), prompt: args.systemPrompt, moduleRef };
}

async function compile(nodeEnv: string, caps: SandboxCapabilities): Promise<TestingModule> {
    Object.assign(process.env, {
        OPENROUTER_API_KEY: 'key',
        AGENT_WORKSPACE_ROOT: '/nonexistent-agent-files-root',
        NODE_ENV: nodeEnv,
    });
    return Test.createTestingModule({
        imports: [
            ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
            LoggerStub,
            AgentFilesModule,
        ],
    })
        .overrideModule(FilesModule)
        .useModule(FilesModuleStub)
        .overrideProvider(SANDBOX_CAPABILITIES)
        .useValue(caps)
        .compile();
}

beforeEach(() => {
    createAgent.mockReset();
    createAgent.mockReturnValue({ invoke: vi.fn() });
});

afterEach(() => {
    process.env = { ...original };
});

describe('AgentFilesModule: сборка песочницы', () => {
    it('в production без strict нет run_script, остальные инструменты есть, промпт его не упоминает', async () => {
        const { tools, prompt } = await toolsAndPrompt('production', {
            ...ALL,
            strictAvailable: false,
        });

        expect(tools).not.toContain('run_script');
        for (const name of ['xlsx_recalc', 'file_preview', 'file_convert', 'publish_file']) {
            expect(tools).toContain(name);
        }
        expect(prompt).not.toContain('run_script');
        expect(prompt).toContain('xlsx_recalc');
    });

    it('в production со strict все инструменты на месте', async () => {
        const { tools, prompt } = await toolsAndPrompt('production', ALL);

        for (const name of ['run_script', 'xlsx_recalc', 'file_preview', 'file_convert']) {
            expect(tools).toContain(name);
        }
        expect(prompt).toContain('run_script');
    });

    it('в development soft-режим не требует bwrap', async () => {
        const { tools } = await toolsAndPrompt('development', { ...ALL, strictAvailable: false });

        expect(tools).toContain('run_script');
    });

    it('без office-движка нет xlsx_recalc, file_preview, file_convert, run_script остаётся', async () => {
        const { tools, prompt } = await toolsAndPrompt('production', {
            ...ALL,
            officeAvailable: false,
        });

        expect(tools).toContain('run_script');
        for (const name of ['xlsx_recalc', 'file_preview', 'file_convert']) {
            expect(tools).not.toContain(name);
            expect(prompt).not.toContain(name);
        }
    });

    it('один ExecutionSlots на процесс и один RecalcRegistries', async () => {
        const { moduleRef } = await toolsAndPrompt('development', ALL);

        expect(moduleRef.get(ExecutionSlots)).toBe(moduleRef.get(ExecutionSlots));
        expect(moduleRef.get(RecalcRegistries)).toBeInstanceOf(RecalcRegistries);
    });
});

describe('resolveToolAvailability', () => {
    const settings = (over: {
        enabled?: boolean;
        isolation?: 'strict' | 'soft';
        sandboxAllowed?: boolean;
        officeEnabled?: boolean;
    }): Parameters<typeof resolveToolAvailability>[0] => ({
        sandbox: {
            enabled: over.enabled ?? true,
            isolation: over.isolation ?? 'strict',
            sandboxAllowed: over.sandboxAllowed ?? true,
        },
        office: { enabled: over.officeEnabled ?? true },
    });

    it('sandbox.enabled=false: run_script нет, office есть', () => {
        expect(resolveToolAvailability(settings({ enabled: false }), ALL)).toEqual({
            script: false,
            office: true,
        });
    });

    it('sandboxAllowed=false (soft в production): run_script нет', () => {
        expect(
            resolveToolAvailability(settings({ isolation: 'soft', sandboxAllowed: false }), ALL)
                .script,
        ).toBe(false);
    });

    it('soft без prlimit и ulimit: run_script нет', () => {
        expect(
            resolveToolAvailability(settings({ isolation: 'soft' }), { ...ALL, softLimiter: null })
                .script,
        ).toBe(false);
    });

    it('soft через ulimit (macOS): run_script есть', () => {
        expect(
            resolveToolAvailability(settings({ isolation: 'soft' }), {
                ...ALL,
                strictAvailable: false,
                softLimiter: 'ulimit',
            }).script,
        ).toBe(true);
    });

    it('нет ни python, ни node: run_script нет', () => {
        expect(
            resolveToolAvailability(settings({}), {
                ...ALL,
                pythonAvailable: false,
                nodeAvailable: false,
            }).script,
        ).toBe(false);
    });

    it('office.enabled=false: office нет даже при доступном движке', () => {
        expect(resolveToolAvailability(settings({ officeEnabled: false }), ALL).office).toBe(false);
    });
});
