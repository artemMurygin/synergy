import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../../../shared/config/env.schema';
import {
    AGENT_FILES_CONFIG,
    isSandboxAllowed,
    DEFAULT_WORKSPACE_DIR_NAME,
    resolveAgentFilesSettings,
} from '../../agent-files.config';

describe('AGENT_FILES_CONFIG', () => {
    it('keeps the current defaults in base', () => {
        expect(AGENT_FILES_CONFIG.base).toMatchObject({
            visionModel: { name: 'anthropic/claude-sonnet-5.5', provider: 'openrouter' },
            visionMaxSidePx: 2000,
            workspaceMaxMb: 100,
            workspaceMaxFiles: 20,
        });
    });

    it.each(['development', 'production'] as const)('uses the vision model in %s', (profile) => {
        expect(AGENT_FILES_CONFIG.forProfile(profile).visionModel).toEqual({
            name: 'anthropic/claude-sonnet-5.5',
            provider: 'openrouter',
        });
    });
});

const configOf = (values: Record<string, unknown>): ConfigService<Env, true> =>
    ({ get: (key: string) => values[key] }) as unknown as ConfigService<Env, true>;

describe('resolveAgentFilesSettings', () => {
    const base = {};

    it('takes limits and vision settings from the module config', () => {
        const settings = resolveAgentFilesSettings(configOf(base));

        expect(settings.limits.maxFiles).toBe(20);
        expect(settings.limits.maxBytes).toBe(100 * 1024 * 1024);
        expect(settings.visionModel?.name).toBe('anthropic/claude-sonnet-5.5');
        expect(settings.visionMaxSidePx).toBe(2000);
    });

    it('uses a dedicated subdirectory of tmpdir, not tmpdir itself, by default', () => {
        const settings = resolveAgentFilesSettings(configOf(base));

        expect(settings.workspaceRoot).toBe(join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME));
        expect(settings.workspaceRoot).not.toBe(tmpdir());
    });

    it('uses AGENT_WORKSPACE_ROOT when set', () => {
        const settings = resolveAgentFilesSettings(
            configOf({ ...base, AGENT_WORKSPACE_ROOT: '/data/ws' }),
        );

        expect(settings.workspaceRoot).toBe('/data/ws');
    });
});

describe('sandbox and office config', () => {
    it('keeps the design D9 defaults in base', () => {
        expect(AGENT_FILES_CONFIG.base.sandbox).toEqual({
            enabled: true,
            allowSoftInProduction: false,
            scriptTimeoutSec: 60,
            scriptTimeoutMaxSec: 180,
            scriptMemoryMb: 768,
            scriptCpuSec: 120,
            outputMaxChars: 20_000,
            maxConcurrent: 2,
            queueWaitSec: 30,
        });
        expect(AGENT_FILES_CONFIG.base.office).toEqual({
            enabled: true,
            convertTimeoutSec: 60,
            renderTimeoutSec: 90,
            previewMaxPages: 5,
            renderDpi: 100,
            recalcMaxLocations: 50,
        });
    });

    it('production profile is strict with container paths', () => {
        const production = AGENT_FILES_CONFIG.forProfile('production');
        expect(production.isolation).toBe('strict');
        expect(production.pythonBin).toBe('/opt/agent-python/bin/python3');
        expect(production.nodeModulesDir).toBe('/opt/agent-node/node_modules');
    });

    it('development profile is soft with local interpreter and backend node_modules', () => {
        const development = AGENT_FILES_CONFIG.forProfile('development');
        expect(development.isolation).toBe('soft');
        expect(development.pythonBin).toBe('python3');
        expect(development.nodeModulesDir).toMatch(/backend[\\/]node_modules$/);
    });

    it('resolves sandbox settings for production', () => {
        const { sandbox } = resolveAgentFilesSettings(configOf({ NODE_ENV: 'production' }));

        expect(sandbox).toMatchObject({
            enabled: true,
            isolation: 'strict',
            sandboxAllowed: true,
            pythonBin: '/opt/agent-python/bin/python3',
            nodeModulesDir: '/opt/agent-node/node_modules',
            scriptTimeoutMaxSec: 180,
            maxConcurrent: 2,
            queueWaitSec: 30,
        });
        expect(sandbox.limits).toMatchObject({
            timeoutSec: 60,
            memoryMb: 768,
            cpuSec: 120,
            outputMaxChars: 20_000,
        });
        expect(sandbox.limits.maxFileBytes).toBeLessThanOrEqual(100 * 1024 * 1024);
    });

    it('resolves soft isolation allowed in development', () => {
        const { sandbox } = resolveAgentFilesSettings(configOf({ NODE_ENV: 'development' }));

        expect(sandbox.isolation).toBe('soft');
        expect(sandbox.sandboxAllowed).toBe(true);
    });

    it('resolves office settings', () => {
        const { office } = resolveAgentFilesSettings(configOf({}));

        expect(office).toEqual(AGENT_FILES_CONFIG.base.office);
    });

    it('forbids soft isolation in production without allowSoftInProduction', () => {
        expect(isSandboxAllowed('soft', 'production', false)).toBe(false);
        expect(isSandboxAllowed('soft', 'production', true)).toBe(true);
        expect(isSandboxAllowed('soft', 'development', false)).toBe(true);
        expect(isSandboxAllowed('strict', 'production', false)).toBe(true);
    });
});
