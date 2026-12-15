import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../shared/config/env.schema';
import {
    AGENT_FILES_CONFIG,
    DEFAULT_WORKSPACE_DIR_NAME,
    PRESENTATIONS_AGENT_CONFIG,
    resolveAgentFilesSettings,
} from './agent-files.config';

const VISION_MODEL = { name: 'anthropic/claude-haiku-5.5', provider: 'openrouter' };

describe('AGENT_FILES_CONFIG', () => {
    it('keeps the current defaults in base', () => {
        expect(AGENT_FILES_CONFIG.base).toEqual({
            visionModel: VISION_MODEL,
            visionMaxSidePx: 2000,
            workspaceMaxMb: 100,
            workspaceMaxFiles: 20,
            reviewModel: { name: 'anthropic/claude-sonnet-5.5', provider: 'openrouter' },
            reviewMaxPages: 12,
            reviewMaxRounds: 3,
            reviewImageMaxSidePx: 1600,
            renderMaxConcurrent: 2,
            renderTimeoutMs: 60_000,
            presentationReadMaxChars: 20_000,
            presentationTheme: expect.objectContaining({
                fontFace: 'Arial',
                palette: expect.any(Array),
                fontSizes: expect.any(Object),
            }),
        });
    });

    it('presentation theme is a valid theme with Arial and font ranges', () => {
        const theme = resolveAgentFilesSettings(configOf({})).presentationTheme;

        expect(theme.fontFace).toBe('Arial');
        expect(theme.palette.length).toBeGreaterThanOrEqual(3);
        expect(theme.fontSizes.heading.minPt).toBeLessThanOrEqual(theme.fontSizes.heading.maxPt);
    });

    it('presentations model defaults to claude-sonnet-5.5 via OpenRouter', () => {
        expect(PRESENTATIONS_AGENT_CONFIG.model).toEqual({
            name: 'anthropic/claude-sonnet-5.5',
            provider: 'openrouter',
        });
    });

    it.each(['development', 'production'] as const)('uses the vision model in %s', (profile) => {
        expect(AGENT_FILES_CONFIG.forProfile(profile).visionModel).toEqual(VISION_MODEL);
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
        expect(settings.visionModel).toEqual(VISION_MODEL);
        expect(settings.visionMaxSidePx).toBe(2000);
    });

    it('uses a dedicated subdirectory of tmpdir, not tmpdir itself, by default', () => {
        const settings = resolveAgentFilesSettings(configOf(base));

        expect(settings.workspaceRoot).toBe(join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME));
        expect(settings.workspaceRoot).not.toBe(tmpdir());
    });

    it('takes render settings from the module config and LIBREOFFICE_PATH from env', () => {
        const defaults = resolveAgentFilesSettings(configOf(base));
        expect(defaults.renderMaxConcurrent).toBe(2);
        expect(defaults.renderTimeoutMs).toBe(60_000);
        expect(defaults.libreOfficePath).toBe('soffice');

        const custom = resolveAgentFilesSettings(
            configOf({ LIBREOFFICE_PATH: '/opt/lo/soffice' }),
        );
        expect(custom.libreOfficePath).toBe('/opt/lo/soffice');
    });

    it('uses AGENT_WORKSPACE_ROOT when set', () => {
        const settings = resolveAgentFilesSettings(
            configOf({ ...base, AGENT_WORKSPACE_ROOT: '/data/ws' }),
        );

        expect(settings.workspaceRoot).toBe('/data/ws');
    });
});
