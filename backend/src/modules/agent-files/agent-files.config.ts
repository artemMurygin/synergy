import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../shared/config/env.schema';
import type { ChatModelSetting } from '../../shared/llm';
import { WorkspaceLimits } from './domain/workspace-limits';
import { TASKS_AGENT_CONFIG } from '../tasks/tasks-agent.config';

const BYTES_IN_MB = 1024 * 1024;

/** Отдельный подкаталог по умолчанию: подметание при старте не должно затрагивать остальной /tmp. */
export const DEFAULT_WORKSPACE_DIR_NAME = 'synergy-agent-workspaces';

/** Модель специалиста по файлам: та же, что у агента задач. */
export const FILES_AGENT_CONFIG: { readonly model: ChatModelSetting } = {
    model: TASKS_AGENT_CONFIG.model,
};

/** Лимит токенов ответа vision-модели. */
export const VISION_MAX_TOKENS = 1500;

export interface AgentFilesSettings {
    readonly workspaceRoot: string;
    readonly limits: WorkspaceLimits;
    /** null — VISION_MODEL не задан, `view_image` не регистрируется. */
    readonly visionModel: ChatModelSetting | null;
    readonly visionMaxSidePx: number;
}

/** Настройки модуля из env: корень папок запусков, лимиты и vision-модель. */
export function resolveAgentFilesSettings(config: ConfigService<Env, true>): AgentFilesSettings {
    const visionName = config.get('VISION_MODEL', { infer: true });
    const root: string | undefined = config.get('AGENT_WORKSPACE_ROOT', { infer: true });
    return {
        workspaceRoot: root ?? join(tmpdir(), DEFAULT_WORKSPACE_DIR_NAME),
        limits: WorkspaceLimits.of({
            maxFiles: config.get('AGENT_WORKSPACE_MAX_FILES', { infer: true }),
            maxBytes: config.get('AGENT_WORKSPACE_MAX_MB', { infer: true }) * BYTES_IN_MB,
        }),
        visionModel: visionName === undefined ? null : { name: visionName, provider: 'omniroute' },
        visionMaxSidePx: config.get('VISION_MAX_SIDE_PX', { infer: true }),
    };
}
