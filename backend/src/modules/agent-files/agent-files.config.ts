import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';
import type { ChatModelSetting } from '../../shared/llm';
import { WorkspaceLimits } from './domain/workspace-limits';
import { TASKS_AGENT_CONFIG } from '../tasks/tasks.config';
import { defineModuleConfig } from '../../shared/config/define-module-config';
import { configProfile } from '../../shared/config/config-profile';
import { DocumentTemplate, TemplateCatalog } from './domain/google/document-template';
import type { GoogleFileKind } from './domain/google/google-file-kind';

const BYTES_IN_MB = 1024 * 1024;

/** Отдельный подкаталог по умолчанию: подметание при старте не должно затрагивать остальной /tmp. */
export const DEFAULT_WORKSPACE_DIR_NAME = 'synergy-agent-workspaces';

/** Модель специалиста по файлам: та же, что у агента задач. */
export const FILES_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: TASKS_AGENT_CONFIG.model,
};

/**
 * Настройки модуля. В env остаётся только `AGENT_WORKSPACE_ROOT` (путь развёртывания).
 * Профильных различий нет.
 */
export const AGENT_FILES_CONFIG = defineModuleConfig({
    base: {
        /** null — модель не выбрана, `view_image` не регистрируется. */
        visionModel: {
            name: 'anthropic/claude-haiku-5.5',
            provider: 'openrouter',
        },
        /** Максимальная сторона изображения для vision, px. */
        visionMaxSidePx: 2000,
        /** Лимит размера рабочей папки запуска, МБ. */
        workspaceMaxMb: 100,
        /** Лимит числа файлов в рабочей папке запуска. */
        workspaceMaxFiles: 20,
        /** Модель визуальной оценки Google-файлов. */
        reviewModel: {
            name: 'anthropic/claude-sonnet-5.5',
            provider: 'openrouter',
        },
        /** Сколько страниц/слайдов оценивается визуально за одну проверку. */
        reviewMaxPages: 12,
        /** Сколько проверок (кругов) допускается на файл за запуск. */
        reviewMaxRounds: 3,
        /** Длинная сторона изображения страницы для оценки, px. */
        reviewImageMaxSidePx: 1600,
        /** Повторы запросов к Google при 429/5xx. */
        googleMaxRetries: 3,
    },
    development: { google: defaultGoogleProfile() },
    production: { google: defaultGoogleProfile() },
});

export interface GoogleTemplateConfig {
    readonly key: string;
    readonly kind: GoogleFileKind;
    readonly fileId: string;
    readonly title: string;
    readonly purpose: string;
}

/** Профильные настройки Google: `sharedDriveId` null — Google выключен. */
export interface GoogleProfile {
    readonly sharedDriveId: string | null;
    readonly folderId: string | null;
    readonly templates: readonly GoogleTemplateConfig[];
}

function defaultGoogleProfile(): GoogleProfile {
    return { sharedDriveId: null, folderId: null, templates: [] };
}

/** Лимит токенов ответа vision-модели. */
export const VISION_MAX_TOKENS = 1500;

export interface GoogleSettings {
    /** Только при кредах сервисного аккаунта и непустом `sharedDriveId`. */
    readonly enabled: boolean;
    readonly sharedDriveId: string | null;
    readonly folderId: string | null;
    readonly templates: TemplateCatalog;
    readonly reviewModel: ChatModelSetting;
    readonly reviewMaxPages: number;
    readonly reviewMaxRounds: number;
    readonly reviewImageMaxSidePx: number;
    readonly maxRetries: number;
}

export interface AgentFilesSettings {
    readonly workspaceRoot: string;
    readonly limits: WorkspaceLimits;
    /** null — модель не выбрана, `view_image` не регистрируется. */
    readonly visionModel: ChatModelSetting | null;
    readonly visionMaxSidePx: number;
    readonly google: GoogleSettings;
}

/** Настройки модуля: значения из `AGENT_FILES_CONFIG`, корень папок запусков из env. */
export function resolveAgentFilesSettings(
    config: ConfigService<Env, true>,
    profileValues: { readonly google: GoogleProfile } = AGENT_FILES_CONFIG.forProfile(
        configProfile(config),
    ),
): AgentFilesSettings {
    const { visionModel, visionMaxSidePx, workspaceMaxMb, workspaceMaxFiles } =
        AGENT_FILES_CONFIG.base;
    const root: string | undefined = config.get('AGENT_WORKSPACE_ROOT', { infer: true });
    return {
        workspaceRoot: root ?? join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME),
        limits: WorkspaceLimits.of({
            maxFiles: workspaceMaxFiles,
            maxBytes: workspaceMaxMb * BYTES_IN_MB,
        }),
        visionModel,
        visionMaxSidePx,
        google: resolveGoogleSettings(config, profileValues.google),
    };
}

function resolveGoogleSettings(
    config: ConfigService<Env, true>,
    google: GoogleProfile,
): GoogleSettings {
    const email: string | undefined = config.get('GOOGLE_SERVICE_ACCOUNT_EMAIL', { infer: true });
    const key: string | undefined = config.get('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY', {
        infer: true,
    });
    const base = AGENT_FILES_CONFIG.base;
    return {
        enabled: Boolean(email) && Boolean(key) && Boolean(google.sharedDriveId),
        sharedDriveId: google.sharedDriveId,
        folderId: google.folderId,
        templates: TemplateCatalog.of(google.templates.map((t) => DocumentTemplate.of(t))),
        reviewModel: base.reviewModel,
        reviewMaxPages: base.reviewMaxPages,
        reviewMaxRounds: base.reviewMaxRounds,
        reviewImageMaxSidePx: base.reviewImageMaxSidePx,
        maxRetries: base.googleMaxRetries,
    };
}
