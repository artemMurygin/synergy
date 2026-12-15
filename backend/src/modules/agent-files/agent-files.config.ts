import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';
import type { ChatModelSetting } from '../../shared/llm';
import { WorkspaceLimits } from './domain/workspace-limits';
import { TASKS_AGENT_CONFIG } from '../tasks/tasks.config';
import { defineModuleConfig } from '../../shared/config/define-module-config';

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
        /** Модель визуальной оценки офисных файлов. */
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
    },
    development: {},
    production: {},
});

/** Лимит токенов ответа vision-модели. */
export const VISION_MAX_TOKENS = 1500;

export interface AgentFilesSettings {
    readonly workspaceRoot: string;
    readonly limits: WorkspaceLimits;
    /** null — модель не выбрана, `view_image` не регистрируется. */
    readonly visionModel: ChatModelSetting | null;
    readonly visionMaxSidePx: number;
}

/** Настройки модуля: значения из `AGENT_FILES_CONFIG`, корень папок запусков из env. */
export function resolveAgentFilesSettings(config: ConfigService<Env, true>): AgentFilesSettings {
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
    };
}
