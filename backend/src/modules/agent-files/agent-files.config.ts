import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';
import type { ChatModelSetting } from '../../shared/llm';
import { WorkspaceLimits } from './domain/workspace-limits';
import { SandboxLimits } from './domain/sandbox-limits';
import type { IsolationMode } from './domain/isolation-mode';
import { configProfile } from '../../shared/config/config-profile';
import { TASKS_AGENT_CONFIG } from '../tasks/tasks.config';
import { defineModuleConfig, type ConfigProfile } from '../../shared/config/define-module-config';

const BYTES_IN_MB = 1024 * 1024;

/** Отдельный подкаталог по умолчанию: подметание при старте не должно затрагивать остальной /tmp. */
export const DEFAULT_WORKSPACE_DIR_NAME = 'synergy-agent-workspaces';

/** Модель специалиста по файлам: та же, что у агента задач. */
export const FILES_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: TASKS_AGENT_CONFIG.model,
};

/** null — vision выключен: нет `view_image`, `file_preview` отдаёт только текст страниц. */
const FILES_VISION_MODEL: ChatModelSetting | null = {
    name: 'anthropic/claude-sonnet-5.5',
    provider: 'openrouter',
};

/**
 * Настройки модуля. В env остаётся только `AGENT_WORKSPACE_ROOT` (путь развёртывания).
 * Профили различаются режимом изоляции скриптов и путями интерпретаторов.
 */
export const AGENT_FILES_CONFIG = defineModuleConfig({
    base: {
        visionModel: FILES_VISION_MODEL,
        /** Максимальная сторона изображения для vision, px. */
        visionMaxSidePx: 2000,
        /** Лимит размера рабочей папки запуска, МБ. */
        workspaceMaxMb: 100,
        /** Лимит числа файлов в рабочей папке запуска. */
        workspaceMaxFiles: 20,
        /** Запуск скриптов агента в песочнице. */
        sandbox: {
            enabled: true,
            /** soft в production запрещён, если не включено явно. */
            allowSoftInProduction: false,
            scriptTimeoutSec: 60,
            scriptTimeoutMaxSec: 180,
            scriptMemoryMb: 768,
            scriptCpuSec: 120,
            outputMaxChars: 20_000,
            maxConcurrent: 2,
            queueWaitSec: 30,
        },
        /** Пересчёт, конвертация и превью документов через LibreOffice. */
        office: {
            enabled: true,
            convertTimeoutSec: 60,
            renderTimeoutSec: 90,
            previewMaxPages: 5,
            renderDpi: 100,
            recalcMaxLocations: 50,
        },
    },
    development: {
        isolation: 'soft',
        pythonBin: 'python3',
        /** Каталог node_modules backend (src/modules/agent-files -> backend). */
        nodeModulesDir: resolve(__dirname, '..', '..', '..', 'node_modules'),
    },
    production: {
        isolation: 'strict',
        pythonBin: '/opt/agent-python/bin/python3',
        nodeModulesDir: '/opt/agent-node/node_modules',
    },
});

/** Лимит токенов ответа vision-модели. */
export const VISION_MAX_TOKENS = 1500;

export interface SandboxSettings {
    readonly enabled: boolean;
    readonly isolation: IsolationMode;
    /** false: soft в production без allowSoftInProduction — запуск скриптов не разрешён. */
    readonly sandboxAllowed: boolean;
    readonly pythonBin: string;
    readonly nodeModulesDir: string;
    readonly limits: SandboxLimits;
    readonly scriptTimeoutMaxSec: number;
    readonly maxConcurrent: number;
    readonly queueWaitSec: number;
}

export interface OfficeSettings {
    readonly enabled: boolean;
    readonly convertTimeoutSec: number;
    readonly renderTimeoutSec: number;
    readonly previewMaxPages: number;
    readonly renderDpi: number;
    readonly recalcMaxLocations: number;
}

/** Мягкая изоляция не защищает секреты backend, поэтому в production нужна явная настройка. */
export function isSandboxAllowed(
    isolation: IsolationMode,
    profile: ConfigProfile,
    allowSoftInProduction: boolean,
): boolean {
    return !(isolation === 'soft' && profile === 'production' && !allowSoftInProduction);
}

export interface AgentFilesSettings {
    readonly workspaceRoot: string;
    readonly limits: WorkspaceLimits;
    /** null — модель не выбрана, `view_image` не регистрируется. */
    readonly visionModel: ChatModelSetting | null;
    readonly visionMaxSidePx: number;
    readonly sandbox: SandboxSettings;
    readonly office: OfficeSettings;
}

/** Настройки модуля: значения из `AGENT_FILES_CONFIG`, корень папок запусков из env. */
export function resolveAgentFilesSettings(config: ConfigService<Env, true>): AgentFilesSettings {
    const profile = configProfile(config);
    const { visionModel, visionMaxSidePx, workspaceMaxMb, workspaceMaxFiles, sandbox, office } =
        AGENT_FILES_CONFIG.base;
    const { isolation, pythonBin, nodeModulesDir } = AGENT_FILES_CONFIG.forProfile(profile);
    const workspaceMaxBytes = workspaceMaxMb * BYTES_IN_MB;
    const root: string | undefined = config.get('AGENT_WORKSPACE_ROOT', { infer: true });
    return {
        workspaceRoot: root ?? join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME),
        limits: WorkspaceLimits.of({
            maxFiles: workspaceMaxFiles,
            maxBytes: workspaceMaxBytes,
        }),
        visionModel,
        visionMaxSidePx,
        sandbox: {
            enabled: sandbox.enabled,
            isolation,
            sandboxAllowed: isSandboxAllowed(isolation, profile, sandbox.allowSoftInProduction),
            pythonBin,
            nodeModulesDir,
            limits: SandboxLimits.of(
                {
                    timeoutSec: sandbox.scriptTimeoutSec,
                    memoryMb: sandbox.scriptMemoryMb,
                    cpuSec: sandbox.scriptCpuSec,
                    maxFileBytes: workspaceMaxBytes,
                    outputMaxChars: sandbox.outputMaxChars,
                },
                workspaceMaxBytes,
            ),
            scriptTimeoutMaxSec: sandbox.scriptTimeoutMaxSec,
            maxConcurrent: sandbox.maxConcurrent,
            queueWaitSec: sandbox.queueWaitSec,
        },
        office: { ...office },
    };
}
