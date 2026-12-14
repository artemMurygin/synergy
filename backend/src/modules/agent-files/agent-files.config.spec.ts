import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../shared/config/env.schema';
import {
    AGENT_FILES_CONFIG,
    type GoogleProfile,
    DEFAULT_WORKSPACE_DIR_NAME,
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
            googleMaxRetries: 3,
        });
    });

    it.each(['development', 'production'] as const)('uses the vision model in %s', (profile) => {
        expect(AGENT_FILES_CONFIG.forProfile(profile).visionModel).toEqual(VISION_MODEL);
    });
});

describe('AGENT_FILES_CONFIG google', () => {
    it.each(['development', 'production'] as const)(
        'has no shared drive and no templates by default in %s',
        (profile) => {
            const { google } = AGENT_FILES_CONFIG.forProfile(profile);
            expect(google.sharedDriveId).toBeNull();
            expect(google.templates).toEqual([]);
        },
    );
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

    it('uses AGENT_WORKSPACE_ROOT when set', () => {
        const settings = resolveAgentFilesSettings(
            configOf({ ...base, AGENT_WORKSPACE_ROOT: '/data/ws' }),
        );

        expect(settings.workspaceRoot).toBe('/data/ws');
    });
});

describe('resolveAgentFilesSettings google', () => {
    const creds = {
        GOOGLE_SERVICE_ACCOUNT_EMAIL: 'sa@project.iam.gserviceaccount.com',
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: 'key',
    };
    const template = {
        key: 'report',
        kind: 'document' as const,
        fileId: 'tpl-1',
        title: 'Отчёт',
        purpose: 'Еженедельный отчёт',
    };
    const profile = (google: Partial<GoogleProfile>): { google: GoogleProfile } => ({
        google: { sharedDriveId: 'drive-1', folderId: null, templates: [], ...google },
    });

    it('is disabled by default (no shared drive)', () => {
        const { google } = resolveAgentFilesSettings(configOf(creds));

        expect(google.enabled).toBe(false);
        expect(google.sharedDriveId).toBeNull();
    });

    it('is disabled without credentials even when the shared drive is set', () => {
        const { google } = resolveAgentFilesSettings(configOf({}), profile({}));

        expect(google.enabled).toBe(false);
    });

    it('is disabled with only one credential', () => {
        const { google } = resolveAgentFilesSettings(
            configOf({ GOOGLE_SERVICE_ACCOUNT_EMAIL: creds.GOOGLE_SERVICE_ACCOUNT_EMAIL }),
            profile({}),
        );

        expect(google.enabled).toBe(false);
    });

    it('is disabled with an empty shared drive id', () => {
        const { google } = resolveAgentFilesSettings(
            configOf(creds),
            profile({ sharedDriveId: '' }),
        );

        expect(google.enabled).toBe(false);
    });

    it('is enabled with credentials and a shared drive id', () => {
        const { google } = resolveAgentFilesSettings(configOf(creds), profile({}));

        expect(google.enabled).toBe(true);
        expect(google.sharedDriveId).toBe('drive-1');
    });

    it('applies defaults for review and retry settings', () => {
        const { google } = resolveAgentFilesSettings(configOf(creds), profile({}));

        expect(google.reviewModel).toEqual({
            name: 'anthropic/claude-sonnet-5.5',
            provider: 'openrouter',
        });
        expect(google.reviewMaxPages).toBe(12);
        expect(google.reviewMaxRounds).toBe(3);
        expect(google.reviewImageMaxSidePx).toBe(1600);
        expect(google.maxRetries).toBe(3);
    });

    it('builds the template catalog from config', () => {
        const { google } = resolveAgentFilesSettings(
            configOf(creds),
            profile({ templates: [template], folderId: 'folder-1' }),
        );

        expect(google.templates.find('report', 'document').fileId).toBe('tpl-1');
        expect(google.templates.list('presentation')).toEqual([]);
        expect(google.folderId).toBe('folder-1');
    });
});
